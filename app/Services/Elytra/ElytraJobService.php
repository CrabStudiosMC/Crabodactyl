<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Elytra;

use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Contracts\Elytra\Job;
use Pterodactyl\Models\BackupRepositoryState;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Pterodactyl\Contracts\Elytra\PreparesJobData;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Pterodactyl\Exceptions\Service\Backup\TooManyBackupsException;
use Pterodactyl\Exceptions\Http\Server\ServerStateConflictException;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Exceptions\Service\Backup\BackupOperationConflictException;

class ElytraJobService
{
    private const ACTIVE_JOB_STATUSES = [
        ElytraJob::STATUS_PENDING,
        ElytraJob::STATUS_SUBMITTED,
        ElytraJob::STATUS_RUNNING,
    ];

    /**
     * Operations that can change a backup repository or the live server files.
     * Download and integrity-check jobs are deliberately read-only and do not
     * participate in delete-all admission.
     */
    private const BACKUP_MUTATION_JOB_TYPES = [
        'backup_create',
        'backup_delete',
        'backup_bulk_delete',
        'backup_restore',
        'backup_delete_all',
        'backup_prune',
    ];

    /**
     * A backup job's durable type and operation are one identity. Admission,
     * server restore state, callback validation, and daemon dispatch consult
     * both fields at different stages, so accepting a mismatched pair could
     * run a destructive operation under the wrong safety policy.
     */
    private const BACKUP_JOB_OPERATIONS = [
        'backup_create' => 'create',
        'backup_delete' => 'delete',
        'backup_bulk_delete' => 'bulk_delete',
        'backup_restore' => 'restore',
        'backup_delete_all' => 'delete_all',
        'backup_prune' => 'prune',
        'backup_integrity' => 'integrity',
    ];

    private array $jobHandlers = [];

    public function __construct(
        private ElytraRepository $elytraRepository,
    ) {
        $this->discoverHandlers();
    }

    private function discoverHandlers(): void
    {
        $handlerClasses = [
            Jobs\BackupJob::class,
        ];

        foreach ($handlerClasses as $handlerClass) {
            if (class_exists($handlerClass)) {
                $handler = app($handlerClass);
                if ($handler instanceof Job) {
                    foreach ($handler::getSupportedJobTypes() as $jobType) {
                        $this->jobHandlers[$jobType] = $handler;
                    }
                }
            }
        }
    }

    public function registerJobHandler(Job $handler): void
    {
        foreach ($handler::getSupportedJobTypes() as $jobType) {
            $this->jobHandlers[$jobType] = $handler;
        }
    }

    public function submitJob(Server $server, string $jobType, array $jobData, User $user): array
    {
        $job = $this->queueJob($server, $jobType, $jobData, $user);

        return $this->submitPersistedJob($job);
    }

    /**
     * Persist a daemon job before attempting any network I/O. Supplying a request ID is used by
     * completion-triggered work to make creation of that durable record idempotent as well.
     */
    public function queueJob(
        Server $server,
        string $jobType,
        array $jobData,
        User $user,
        ?string $requestId = null,
    ): ElytraJob {
        $handler = $this->getJobHandler($jobType);
        $validatedData = $handler->validateJobData($jobData);
        $this->assertBackupJobIdentity($jobType, $validatedData);
        $requestedData = $validatedData;

        if ($requestId !== null && !Str::isUuid($requestId)) {
            throw new \InvalidArgumentException('The Elytra job request ID must be a UUID.');
        }

        if ($requestId !== null) {
            $existing = DB::transaction(function () use ($requestId, $server, $jobType, $user, $requestedData): ?ElytraJob {
                $job = ElytraJob::query()->where('uuid', $requestId)->lockForUpdate()->first();
                if ($job === null) {
                    return null;
                }

                if (!$this->queuedJobMatches($job, $server, $jobType, $user, $requestedData)) {
                    throw new \LogicException('An Elytra job request ID was reused with a different payload.');
                }

                // Hold the job row through the server-state decision. Without
                // this lock, a terminal callback could clear the restore state
                // between isCompleted() and markServerRestoring(), leaving a
                // completed idempotent retry to reassert a stuck conflict.
                if ($jobType === 'backup_restore' && !$job->isCompleted()) {
                    $this->markServerRestoring($server, true);
                }

                return $job;
            });
            if ($existing !== null) {
                return $existing;
            }
        }

        // delete_all must capture its immutable target list inside the same
        // server-locked transaction that excludes other backup mutations.
        if ($handler instanceof PreparesJobData && $jobType !== 'backup_delete_all') {
            $validatedData = $handler->prepareJobData($server, $validatedData);
        }

        // These values are part of the daemon request, therefore they must be generated once and
        // stored before the first attempt. A retry must never create a second backup UUID or name.
        if ($jobType === 'backup_create') {
            $validatedData['backup_uuid'] = (string) Str::uuid();
            $validatedData['name'] = $validatedData['name'] ?? ('Backup at ' . now()->format('Y-m-d Hi'));
            $validatedData['ignored'] = $validatedData['ignored'] ?? '';
            $validatedData['adapter'] = $validatedData['adapter'] ?? Backup::ADAPTER_RUSTIC_LOCAL;
        }

        $attributes = [
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => $jobType,
            'job_data' => $validatedData,
            'status' => ElytraJob::STATUS_PENDING,
            'progress' => 0,
            'created_at' => CarbonImmutable::now(),
        ];

        return DB::transaction(function () use ($requestId, $attributes, $server, $jobType, $user, $requestedData, $handler): ElytraJob {
            $lockedServer = $server;
            if ($jobType === 'backup_integrity') {
                // Integrity checks are read-only and must not participate in
                // mutation admission. They are still expensive enough to need
                // one per-server admission lock, otherwise two simultaneous UI
                // requests can both miss an exists() check and saturate S3.
                $lockedServer = Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();

                if ($requestId !== null) {
                    $existing = ElytraJob::query()->where('uuid', $requestId)->first();
                    if ($existing !== null) {
                        if (!$this->queuedJobMatches($existing, $lockedServer, $jobType, $user, $requestedData)) {
                            throw new \LogicException('An Elytra job request ID was reused with a different payload.');
                        }

                        return $existing;
                    }
                }

                $activeIntegrityCheck = ElytraJob::query()
                    ->where('server_id', $lockedServer->id)
                    ->where('job_type', 'backup_integrity')
                    ->whereIn('status', self::ACTIVE_JOB_STATUSES)
                    ->oldest('id')
                    ->first();
                if ($activeIntegrityCheck !== null) {
                    $activeMode = $activeIntegrityCheck->job_data['mode'] ?? null;
                    $requestedMode = $attributes['job_data']['mode'];
                    if (!is_string($activeMode) || !hash_equals($activeMode, $requestedMode)) {
                        throw new BackupOperationConflictException('A different backup integrity check is already active. Wait for it to finish before requesting this mode.');
                    }

                    return $activeIntegrityCheck;
                }
            }

            if ($this->isBackupMutation($jobType)) {
                // Every mutation is admitted while holding one common server
                // row lock. This serializes all entry points, including queue
                // workers and the generic jobs endpoint, without relying on
                // their individual pre-checks.
                $lockedServer = Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();

                // A concurrent first submission using the same durable request
                // ID may have won the server lock after the fast-path lookup
                // above. Treat it as an idempotent replay before considering
                // capacity or conflicts.
                if ($requestId !== null) {
                    $existing = ElytraJob::query()->where('uuid', $requestId)->first();
                    if ($existing !== null) {
                        if (!$this->queuedJobMatches($existing, $lockedServer, $jobType, $user, $requestedData)) {
                            throw new \LogicException('An Elytra job request ID was reused with a different payload.');
                        }
                        if ($jobType === 'backup_restore' && !$existing->isCompleted()) {
                            $this->markServerRestoring($lockedServer, true);
                        }

                        return $existing;
                    }
                }

                $attributes['job_data'] = $this->enforceBackupAdmission(
                    $lockedServer,
                    $jobType,
                    $attributes['job_data'],
                );

                if ($jobType === 'backup_create') {
                    // Record repository identity before the daemon can initialize
                    // it. Even a failed first snapshot may leave an empty or
                    // partial repository that must remain discoverable after the
                    // node's default adapter changes.
                    BackupRepositoryState::query()->firstOrCreate([
                        'server_id' => $lockedServer->id,
                        'adapter' => $attributes['job_data']['adapter'],
                    ]);
                }

                if ($jobType === 'backup_delete_all' && $handler instanceof PreparesJobData) {
                    $attributes['job_data'] = $handler->prepareJobData($lockedServer, $attributes['job_data']);
                }
            }

            if ($jobType === 'backup_prune') {
                // Serialize the active-prune decision on the server row. A plain
                // exists() check would allow concurrent manual and scheduled
                // requests to both observe an empty queue and create duplicate
                // jobs for the same repository which then hold the server-wide
                // repository lease back-to-back.
                $adapter = $attributes['job_data']['adapter'];
                $activePrune = ElytraJob::query()
                    ->where('server_id', $server->id)
                    ->where('job_type', 'backup_prune')
                    ->where('job_data->adapter', $adapter)
                    ->whereIn('status', self::ACTIVE_JOB_STATUSES)
                    ->oldest('id')
                    ->first();

                if ($activePrune !== null) {
                    return $activePrune;
                }

                // Capture both the deletion generation and the maintenance phase
                // while holding the same lock used by delete completion and prune
                // deduplication. A due follow-up may clear only the exact durable
                // marker it observed; a primary pass may advance only the deletion
                // generation it observed.
                $adapter = $attributes['job_data']['adapter'];
                $repositoryState = BackupRepositoryState::query()->firstOrCreate([
                    'server_id' => $server->id,
                    'adapter' => $adapter,
                ]);
                $attributes['job_data']['target_prune_generation'] = (int) $repositoryState->prune_generation;
                $isDirty = $repositoryState->prune_generation > $repositoryState->pruned_generation;
                $followUpDueAt = $repositoryState->follow_up_prune_due_at;
                if (!$isDirty && $followUpDueAt !== null && $followUpDueAt->isFuture()) {
                    throw new BackupOperationConflictException(sprintf('Repository cleanup is waiting for Rustic\'s safety window. Try again after %s.', $followUpDueAt->toIso8601String()));
                }
                $isFollowUpDue = !$isDirty
                    && $followUpDueAt !== null
                    && $followUpDueAt->lessThanOrEqualTo(CarbonImmutable::now());

                $attributes['job_data']['prune_phase'] = $isFollowUpDue ? 'follow_up' : 'primary';
                if ($isFollowUpDue) {
                    // Store a second-resolution value because the database timestamp
                    // is also second-resolution on supported production databases.
                    $attributes['job_data']['target_follow_up_due_at'] = $followUpDueAt->getTimestamp();
                }
            }

            if ($requestId === null) {
                if ($jobType === 'backup_restore') {
                    $this->markServerRestoring($server, false);
                }

                return ElytraJob::create($attributes);
            }

            $job = ElytraJob::firstOrCreate(['uuid' => $requestId], $attributes);
            if (!$this->queuedJobMatches($job, $server, $jobType, $user, $requestedData)) {
                throw new \LogicException('An Elytra job request ID was reused with a different payload.');
            }
            if ($jobType === 'backup_restore' && !$job->isCompleted()) {
                $this->markServerRestoring($server, !$job->wasRecentlyCreated);
            }

            return $job;
        });
    }

    /**
     * @param array<string, mixed> $jobData
     */
    private function assertBackupJobIdentity(string $jobType, array $jobData): void
    {
        $expectedOperation = self::BACKUP_JOB_OPERATIONS[$jobType] ?? null;
        if ($expectedOperation === null) {
            return;
        }

        if (($jobData['operation'] ?? null) !== $expectedOperation) {
            throw ValidationException::withMessages(['job_type' => sprintf('The %s job type must use the %s operation.', $jobType, $expectedOperation)]);
        }
    }

    private function isBackupMutation(string $jobType): bool
    {
        return in_array($jobType, self::BACKUP_MUTATION_JOB_TYPES, true);
    }

    /**
     * Enforce repository-wide exclusion and reserve backup-count capacity.
     * The caller must hold the server row lock until the new ElytraJob row and,
     * for delete-all, its immutable target list have been persisted.
     */
    private function enforceBackupAdmission(Server $server, string $jobType, array $jobData): array
    {
        $activeMutations = ElytraJob::query()
            ->where('server_id', $server->id)
            ->whereIn('status', self::ACTIVE_JOB_STATUSES);

        if ($jobType === 'backup_delete_all') {
            if ((clone $activeMutations)->whereIn('job_type', self::BACKUP_MUTATION_JOB_TYPES)->exists()) {
                throw new BackupOperationConflictException('Cannot delete all backups while another backup operation is active. Wait for it to finish and try again.');
            }
        } elseif ((clone $activeMutations)->where('job_type', 'backup_delete_all')->exists()) {
            throw new BackupOperationConflictException('All backups are currently being deleted. Wait for that operation to finish before starting another backup operation.');
        }

        if ($jobType !== 'backup_create') {
            return $jobData;
        }

        if (!$server->allowsBackups()) {
            throw new TooManyBackupsException(0, 'Backups are disabled for this server.');
        }

        $activeCreateCount = (clone $activeMutations)
            ->where('job_type', 'backup_create')
            ->count();

        if ($server->hasBackupStorageLimit()) {
            $storageLimitBytes = $server->getBackupStorageLimitBytes();
            $repositoryBytes = $server->calculatedRepositoryBackupBytes();

            // Rustic repositories are deduplicated, so the physical size of a
            // new snapshot cannot be predicted before it completes. Admit at
            // most one create against a storage-limited repository, then use
            // the resulting authoritative/conservative repository total for
            // the next decision. This bounds overshoot to one admitted backup.
            if ($storageLimitBytes !== null && $repositoryBytes >= $storageLimitBytes) {
                throw new TooManyBackupsException($server->backup_limit ?? 0, sprintf('Cannot create a new backup, this server has reached its storage limit of %d MB.', $server->backup_storage_limit));
            }

            if ($activeCreateCount > 0) {
                throw new BackupOperationConflictException('Another backup is currently being created. Wait for it to finish so repository storage usage can be measured before creating another backup.');
            }
        }

        $isAutomatic = (bool) ($jobData['is_automatic'] ?? false);
        if ($isAutomatic) {
            // Persist the exact upper boundary of backups that existed when
            // capacity was reserved. Completion-time rotation must never pick
            // a snapshot produced by a concurrent create admitted afterwards.
            $jobData['rotation_max_backup_id'] = (int) ($server->backups()->max('id') ?? 0);
        }

        if (!$server->hasBackupCountLimit()) {
            return $jobData;
        }

        $projectedCount = $server->successfulBackupsCount() + $activeCreateCount + 1;
        $requiredRotationCount = $projectedCount - $server->backup_limit;

        if ($requiredRotationCount <= 0) {
            return $jobData;
        }

        if (!$isAutomatic) {
            throw new TooManyBackupsException($server->backup_limit);
        }

        // Do not promise an automatic rotation using a snapshot that another
        // active deletion already owns. If that deletion succeeds the count
        // naturally falls; if it fails, the new backup still cannot exceed the
        // configured limit without a distinct unlocked rotation candidate.
        $activeDeletionTargets = $this->activeDeletionTargetUuids($server);
        $deletableBackups = $server->backups()
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->when($activeDeletionTargets !== [], fn ($query) => $query->whereNotIn('uuid', $activeDeletionTargets))
            ->count();

        if ($deletableBackups < $requiredRotationCount) {
            throw new TooManyBackupsException($server->backup_limit, 'The backup limit has been reached and there are not enough unlocked backups available for automatic rotation. Unlock or delete a backup and try again.');
        }

        return $jobData;
    }

    public function backupHasActiveDeletion(Server $server, string $backupUuid): bool
    {
        return in_array($backupUuid, $this->activeDeletionTargetUuids($server), true);
    }

    /** @return string[] */
    private function activeDeletionTargetUuids(Server $server): array
    {
        return ElytraJob::query()
            ->where('server_id', $server->id)
            ->whereIn('job_type', ['backup_delete', 'backup_bulk_delete', 'backup_delete_all'])
            ->whereIn('status', self::ACTIVE_JOB_STATUSES)
            ->get(['job_type', 'job_data'])
            ->flatMap(function (ElytraJob $job): array {
                if ($job->job_type === 'backup_delete') {
                    return [$job->job_data['backup_uuid'] ?? null];
                }

                if ($job->job_type === 'backup_delete_all') {
                    return collect($job->job_data['backups'] ?? [])->pluck('uuid')->all();
                }

                return collect($job->job_data['groups'] ?? [])
                    ->flatMap(fn (array $group) => collect($group['backups'] ?? [])->pluck('backup_uuid'))
                    ->all();
            })
            ->filter(fn ($uuid) => is_string($uuid) && $uuid !== '')
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Claim the Panel conflict state in the same transaction that creates the
     * durable restore job. A second, unrelated restore cannot hide behind an
     * already-restoring status; only an idempotent lookup of the same request
     * may reassert it.
     */
    private function markServerRestoring(Server $server, bool $allowExisting): void
    {
        $locked = Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();
        if ($locked->status !== null && !($allowExisting && $locked->status === Server::STATUS_RESTORING_BACKUP)) {
            throw new ServerStateConflictException($locked);
        }

        if ($locked->status !== Server::STATUS_RESTORING_BACKUP) {
            $locked->update(['status' => Server::STATUS_RESTORING_BACKUP]);
        }
        $server->status = Server::STATUS_RESTORING_BACKUP;
    }

    /**
     * Release the restore conflict state only when no different durable restore
     * can still mutate the server. The current terminal job is deliberately
     * excluded because completion side effects run before its status marker.
     */
    private function clearServerRestoringIfNoOtherJob(ElytraJob $job): void
    {
        $hasOtherRestore = ElytraJob::query()
            ->where('server_id', $job->server_id)
            ->where('id', '!=', $job->id)
            ->where('job_type', 'backup_restore')
            ->whereIn('status', [
                ElytraJob::STATUS_PENDING,
                ElytraJob::STATUS_SUBMITTED,
                ElytraJob::STATUS_RUNNING,
            ])
            ->exists();

        if (!$hasOtherRestore) {
            Server::query()
                ->whereKey($job->server_id)
                ->where('status', Server::STATUS_RESTORING_BACKUP)
                ->update(['status' => null]);
        }
    }

    private function queuedJobMatches(
        ElytraJob $job,
        Server $server,
        string $jobType,
        User $user,
        array $requestedData,
    ): bool {
        if ($job->server_id !== $server->id || $job->user_id !== $user->id || $job->job_type !== $jobType) {
            return false;
        }

        foreach ($requestedData as $key => $value) {
            // Nullable omitted/defaulted values are materialized before the first submission.
            if ($value === null) {
                continue;
            }
            if (!array_key_exists($key, $job->job_data) || $job->job_data[$key] !== $value) {
                return false;
            }
        }

        return true;
    }

    /**
     * Submit an already-persisted job. Unknown transport outcomes remain pending so the scheduled
     * reconciler can retry the exact same request ID and payload.
     */
    public function submitPersistedJob(ElytraJob|string $job, bool $force = false): array
    {
        $jobUuid = $job instanceof ElytraJob ? $job->uuid : $job;
        [$job, $claimed] = DB::transaction(function () use ($jobUuid, $force): array {
            $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();

            if ($locked->status !== ElytraJob::STATUS_PENDING) {
                return [$locked, false];
            }

            if (!$force && $locked->next_retry_at !== null && $locked->next_retry_at->isFuture()) {
                return [$locked, false];
            }

            $attempts = $locked->submission_attempts + 1;
            $locked->update([
                'submission_attempts' => $attempts,
                'next_retry_at' => CarbonImmutable::now()->addSeconds($this->retryDelaySeconds($attempts)),
                'status_message' => 'Submitting job to Elytra.',
            ]);

            return [$locked->refresh(), true];
        });

        if (!$claimed) {
            if ($job->cancel_requested_at !== null && !$job->isCompleted()) {
                $job = $this->reconcileCancellation($job);
            }

            return $this->formatSubmissionResponse($job);
        }

        $handler = $this->getJobHandler($job->job_type);
        $daemonAccepted = false;

        try {
            $elytraJobId = $handler->submitToElytra($job->server, $job, $this->elytraRepository);
            $daemonAccepted = true;

            $job = DB::transaction(function () use ($jobUuid, $elytraJobId): ElytraJob {
                $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();

                if ($locked->elytra_job_id !== null && !hash_equals($locked->elytra_job_id, $elytraJobId)) {
                    throw new \UnexpectedValueException('Elytra returned a different daemon job ID for the same request ID.');
                }

                // An early callback may already have advanced or completed the job. Bind the
                // daemon identity if needed, but only the original pending state may become submitted.
                $updates = ['next_retry_at' => null];
                if ($locked->elytra_job_id === null) {
                    $updates['elytra_job_id'] = $elytraJobId;
                }
                if ($locked->status === ElytraJob::STATUS_PENDING) {
                    $updates += [
                        'status' => ElytraJob::STATUS_SUBMITTED,
                        'status_message' => 'Job submitted to Elytra successfully.',
                        'error_message' => null,
                        'submitted_at' => CarbonImmutable::now(),
                    ];
                }

                $locked->update($updates);

                return $locked->refresh();
            });

            if ($job->cancel_requested_at !== null && !$job->isCompleted()) {
                $job = $this->reconcileCancellation($job);
            }

            return $this->formatSubmissionResponse($job);
        } catch (\Throwable $e) {
            if ($this->isAmbiguousSubmissionFailure($e, $daemonAccepted)) {
                $job = DB::transaction(function () use ($jobUuid): ElytraJob {
                    $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
                    if ($locked->status === ElytraJob::STATUS_PENDING) {
                        $locked->update([
                            'status_message' => 'Waiting to reconcile the Elytra submission.',
                            'error_message' => null,
                        ]);
                    }

                    return $locked->refresh();
                });

                Log::warning('Elytra job submission has an unknown outcome and will be reconciled', [
                    'job_id' => $job->uuid,
                    'job_type' => $job->job_type,
                    'attempt' => $job->submission_attempts,
                    'error' => $e->getMessage(),
                ]);

                return $this->formatSubmissionResponse($job);
            }

            $job = DB::transaction(function () use ($jobUuid, $e): ElytraJob {
                $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
                if ($locked->status === ElytraJob::STATUS_PENDING) {
                    $locked->update([
                        'status' => ElytraJob::STATUS_FAILED,
                        'status_message' => 'Elytra rejected the job submission.',
                        'error_message' => str_starts_with($locked->job_type, 'backup_')
                            ? 'Backup operation failed. Please contact an administrator for details.'
                            : $e->getMessage(),
                        'next_retry_at' => null,
                        'completed_at' => CarbonImmutable::now(),
                    ]);
                }

                if ($locked->job_type === 'backup_restore' && $locked->isCompleted()) {
                    $this->clearServerRestoringIfNoOtherJob($locked);
                }

                return $locked->refresh();
            });

            Log::error('Failed to submit job to Elytra', [
                'job_id' => $job->uuid,
                'job_type' => $job->job_type,
                'error' => $e->getMessage(),
            ]);

            throw $e;
        }
    }

    public function reconcilePendingJobs(int $limit = 100): int
    {
        $jobUuids = ElytraJob::query()
            ->whereIn('status', [ElytraJob::STATUS_PENDING, ElytraJob::STATUS_SUBMITTED, ElytraJob::STATUS_RUNNING])
            ->where(function ($query) {
                $query->where('status', ElytraJob::STATUS_PENDING)
                    ->orWhereNotNull('cancel_requested_at')
                    ->orWhere(function ($query) {
                        $query->whereIn('status', [ElytraJob::STATUS_SUBMITTED, ElytraJob::STATUS_RUNNING])
                            ->where('submission_attempts', 0);
                    });
            })
            ->where(function ($query) {
                $query->whereNull('next_retry_at')->orWhere('next_retry_at', '<=', CarbonImmutable::now());
            })
            ->orderBy('id')
            ->limit($limit)
            ->pluck('uuid');

        $attempted = 0;
        foreach ($jobUuids as $jobUuid) {
            try {
                $job = ElytraJob::query()->where('uuid', $jobUuid)->first();
                if ($job !== null && $this->isLegacyInFlightJob($job)) {
                    $this->terminalizeLegacyInFlightJob($job);
                } elseif ($job?->cancel_requested_at !== null && $job->elytra_job_id !== null) {
                    $this->reconcileCancellation($job);
                } else {
                    $this->submitPersistedJob($jobUuid);
                }
            } catch (\Throwable $e) {
                // Permanent failures are marked terminal by submitPersistedJob. Continue so one
                // invalid row cannot starve later reconciliation work.
                Log::warning('Elytra job reconciliation attempt failed', [
                    'job_id' => $jobUuid,
                    'error' => $e->getMessage(),
                ]);
            }
            ++$attempted;
        }

        return $attempted;
    }

    private function formatSubmissionResponse(ElytraJob $job): array
    {
        $handler = $this->getJobHandler($job->job_type);

        return [
            'job_id' => $job->uuid,
            'elytra_job_id' => $job->elytra_job_id,
            'status' => $job->status,
            'message' => $job->status_message ?? 'Job is pending submission to Elytra.',
            'data' => $handler->formatJobResponse($job),
        ];
    }

    private function retryDelaySeconds(int $attempt): int
    {
        return min(300, 5 * (2 ** min(max($attempt - 1, 0), 6)));
    }

    private function isAmbiguousSubmissionFailure(\Throwable $exception, bool $daemonAccepted = false): bool
    {
        if ($daemonAccepted || $exception instanceof \UnexpectedValueException) {
            return true;
        }

        if (!$exception instanceof DaemonConnectionException) {
            return false;
        }

        $status = $exception->getStatusCode();

        // These statuses prove that the versioned route was not accepted. In particular, an old
        // daemon cannot match /api/v2 and therefore cannot have started the requested operation.
        if (in_array($status, [404, 405, 501], true)) {
            return false;
        }

        // No response, daemon errors, timeouts, and throttling can all occur after the daemon
        // accepted the request. Retrying is safe because the stable request ID is unchanged.
        return $status >= 500 || in_array($status, [408, 425, 429], true);
    }

    private function isLegacyInFlightJob(ElytraJob $job): bool
    {
        return $job->submission_attempts === 0
            && in_array($job->status, [ElytraJob::STATUS_SUBMITTED, ElytraJob::STATUS_RUNNING], true);
    }

    /**
     * Jobs already submitted before the durable-v2 lifecycle was deployed cannot be recovered by
     * request ID after a daemon upgrade. Mark their unknown outcome explicitly and run the normal
     * failure cleanup so restore conflicts and scheduled backup runs cannot remain stuck forever.
     */
    private function terminalizeLegacyInFlightJob(ElytraJob|string $job): ElytraJob
    {
        $jobUuid = $job instanceof ElytraJob ? $job->uuid : $job;

        return DB::transaction(function () use ($jobUuid): ElytraJob {
            $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
            if (!$this->isLegacyInFlightJob($locked)) {
                return $locked;
            }

            $message = 'Legacy Elytra job outcome is unavailable after the durable lifecycle upgrade.';
            $this->getJobHandler($locked->job_type)->processStatusUpdate($locked, [
                'status' => ElytraJob::STATUS_FAILED,
                'successful' => false,
                'message' => $message,
                'error_message' => $message,
            ]);
            $locked->update([
                'status' => ElytraJob::STATUS_FAILED,
                'status_message' => $message,
                'error_message' => str_starts_with($locked->job_type, 'backup_')
                    ? 'Backup operation failed during the Elytra lifecycle upgrade. Please contact an administrator for details.'
                    : $message,
                'next_retry_at' => null,
                'completed_at' => CarbonImmutable::now(),
            ]);

            return $locked->refresh();
        });
    }

    /**
     * Resolve conflicting legacy fields into one state. For terminal callbacks, an explicit
     * daemon failure/cancellation wins; otherwise `successful=false` converts "completed" into
     * failed (notably for partial bulk-operation results).
     *
     * @return array{string, bool}
     */
    private function canonicalizeCallbackStatus(array $statusData): array
    {
        $status = $statusData['status'] ?? null;
        $successful = (bool) ($statusData['successful'] ?? false);

        if ($status === ElytraJob::STATUS_CANCELLED) {
            return [ElytraJob::STATUS_CANCELLED, false];
        }

        if ($status === ElytraJob::STATUS_FAILED) {
            return [ElytraJob::STATUS_FAILED, false];
        }

        if ($status === ElytraJob::STATUS_COMPLETED || $status === null) {
            return $successful
                ? [ElytraJob::STATUS_COMPLETED, true]
                : [ElytraJob::STATUS_FAILED, false];
        }

        return [$status, $successful];
    }

    private function reconcileCancellation(ElytraJob|string $job, bool $force = false): ElytraJob
    {
        $jobUuid = $job instanceof ElytraJob ? $job->uuid : $job;
        [$job, $claimed] = DB::transaction(function () use ($jobUuid, $force): array {
            $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
            if ($locked->isCompleted() || $locked->cancel_requested_at === null || $locked->elytra_job_id === null) {
                return [$locked, false];
            }

            if (!$force && $locked->next_retry_at !== null && $locked->next_retry_at->isFuture()) {
                return [$locked, false];
            }

            $attempts = $locked->cancellation_attempts + 1;
            $locked->update([
                'cancellation_attempts' => $attempts,
                'next_retry_at' => CarbonImmutable::now()->addSeconds($this->retryDelaySeconds($attempts)),
                'status_message' => 'Cancelling job on Elytra.',
            ]);

            return [$locked->refresh(), true];
        });

        if (!$claimed) {
            return $job;
        }

        $cancelAccepted = false;
        try {
            $this->getJobHandler($job->job_type)->cancelOnElytra($job->server, $job, $this->elytraRepository);
            $cancelAccepted = true;

            return DB::transaction(function () use ($jobUuid): ElytraJob {
                $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
                if ($locked->isCompleted()) {
                    return $locked;
                }

                // A 2xx response means Elytra accepted the cancellation request; it does not
                // prove a running operation stopped before its irreversible commit. Keep the
                // Panel row non-terminal until Elytra's worker publishes its durable final
                // outcome. This prevents a late cancel from hiding a created/deleted S3
                // snapshot or an already-swapped restore.
                $locked->update([
                    'status_message' => 'Cancellation accepted; waiting for Elytra to stop the job.',
                    'error_message' => null,
                ]);

                return $locked->refresh();
            });
        } catch (\Throwable $e) {
            if ($this->isAmbiguousSubmissionFailure($e, $cancelAccepted)) {
                $job = DB::transaction(function () use ($jobUuid): ElytraJob {
                    $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
                    if (!$locked->isCompleted()) {
                        $locked->update(['status_message' => 'Waiting to reconcile Elytra cancellation.']);
                    }

                    return $locked->refresh();
                });

                Log::warning('Elytra job cancellation has an unknown outcome and will be reconciled', [
                    'job_id' => $job->uuid,
                    'attempt' => $job->cancellation_attempts,
                    'error' => $e->getMessage(),
                ]);

                return $job;
            }

            DB::transaction(function () use ($jobUuid): void {
                $locked = ElytraJob::query()->where('uuid', $jobUuid)->lockForUpdate()->firstOrFail();
                if (!$locked->isCompleted()) {
                    $locked->update([
                        'cancel_requested_at' => null,
                        'next_retry_at' => null,
                        'status_message' => 'Elytra rejected the cancellation request.',
                    ]);
                }
            });

            throw $e;
        }
    }

    public function getJobStatus(Server $server, string $jobId): ?array
    {
        $job = ElytraJob::where('uuid', $jobId)
            ->where('server_id', $server->id)
            ->first();

        if (!$job) {
            return null;
        }

        $handler = $this->getJobHandler($job->job_type);

        return [
            'job_id' => $job->uuid,
            'elytra_job_id' => $job->elytra_job_id,
            'type' => $job->job_type,
            'status' => $job->status,
            'progress' => $job->progress,
            'message' => $job->status_message,
            'error' => $job->error_message,
            'created_at' => $job->created_at,
            'submitted_at' => $job->submitted_at,
            'completed_at' => $job->completed_at,
            'data' => $handler->formatJobResponse($job),
        ];
    }

    public function cancelJob(Server $server, string $jobId): array
    {
        $job = DB::transaction(function () use ($server, $jobId): ElytraJob {
            $locked = ElytraJob::query()
                ->where('uuid', $jobId)
                ->where('server_id', $server->id)
                ->lockForUpdate()
                ->first();

            if ($locked === null) {
                throw new \Exception('Job not found');
            }

            if ($locked->isCompleted()) {
                throw new \Exception('Job cannot be cancelled in current status');
            }

            if ($locked->elytra_job_id === null && $locked->submission_attempts === 0) {
                $message = 'Job cancelled before submission to Elytra.';
                $this->getJobHandler($locked->job_type)->processStatusUpdate($locked, [
                    'status' => ElytraJob::STATUS_CANCELLED,
                    'successful' => false,
                    'message' => $message,
                ]);
                $locked->update([
                    'status' => ElytraJob::STATUS_CANCELLED,
                    'status_message' => $message,
                    'error_message' => null,
                    'cancel_requested_at' => $locked->cancel_requested_at ?? CarbonImmutable::now(),
                    'next_retry_at' => null,
                    'completed_at' => CarbonImmutable::now(),
                ]);

                return $locked->refresh();
            }

            $locked->update([
                'cancel_requested_at' => $locked->cancel_requested_at ?? CarbonImmutable::now(),
                'next_retry_at' => null,
                'status_message' => 'Cancellation requested.',
            ]);

            return $locked->refresh();
        });

        if ($job->isCompleted()) {
            return [
                'job_id' => $job->uuid,
                'status' => $job->status,
                'message' => 'Job cancelled successfully',
            ];
        }

        // A lost creation response leaves no daemon ID to cancel. Re-submit the same stable
        // request ID to recover the binding; the daemon deduplicates it and no backup UUID changes.
        if ($job->elytra_job_id === null) {
            $this->submitPersistedJob($job, true);
        } else {
            $this->reconcileCancellation($job, true);
        }

        $job->refresh();

        return [
            'job_id' => $job->uuid,
            'status' => $job->status,
            'message' => $job->status === ElytraJob::STATUS_CANCELLED
                ? 'Job cancelled successfully'
                : 'Cancellation is pending reconciliation with Elytra.',
        ];
    }

    public function listJobs(Server $server, ?string $jobType = null, ?string $status = null, bool $activeOnly = false): array
    {
        $query = ElytraJob::where('server_id', $server->id);

        if ($jobType) {
            $query->where('job_type', $jobType);
        }

        if ($status) {
            $query->where('status', $status);
        }

        if ($activeOnly) {
            $query->whereIn('status', [
                ElytraJob::STATUS_PENDING,
                ElytraJob::STATUS_SUBMITTED,
                ElytraJob::STATUS_RUNNING,
            ])->limit(100);
        }

        $jobs = $query->orderBy('created_at', 'desc')->get();
        $backupUuids = $jobs
            ->map(fn (ElytraJob $job) => $job->job_data['backup_uuid'] ?? null)
            ->filter()
            ->unique()
            ->values();

        if ($backupUuids->isNotEmpty()) {
            $server->setRelation('backups', $server->backups()->whereIn('uuid', $backupUuids)->get());
        }

        $jobs->each(fn (ElytraJob $job) => $job->setRelation('server', $server));

        return $jobs->map(function ($job) {
            $handler = $this->getJobHandler($job->job_type);

            return [
                'job_id' => $job->uuid,
                'elytra_job_id' => $job->elytra_job_id,
                'type' => $job->job_type,
                'status' => $job->status,
                'progress' => $job->progress,
                'message' => $job->status_message,
                'error' => $job->error_message,
                'created_at' => $job->created_at,
                'submitted_at' => $job->submitted_at,
                'completed_at' => $job->completed_at,
                'data' => $handler->formatJobResponse($job),
            ];
        })->toArray();
    }

    public function updateJobStatus(string $elytraJobId, array $statusData, Node $node): void
    {
        DB::transaction(function () use ($elytraJobId, $statusData, $node): void {
            $requestId = $statusData['request_id'] ?? null;
            $query = ElytraJob::query();

            // New daemons correlate directly to the durable Panel UUID. Legacy daemons omit the
            // request ID and continue to use the daemon-generated route parameter.
            $job = $requestId !== null
                ? $query->where('uuid', $requestId)->lockForUpdate()->first()
                : $query->where('elytra_job_id', $elytraJobId)->lockForUpdate()->first();

            if ($job === null) {
                Log::warning('Received status update for unknown Elytra job identity', [
                    'elytra_job_id' => $elytraJobId,
                    'request_id' => $requestId,
                ]);

                // Do not acknowledge an early or unknown callback: a retry can succeed after the
                // creation response has bound the legacy daemon ID (or after replication catches up).
                throw new HttpException(Response::HTTP_SERVICE_UNAVAILABLE, 'Elytra job identity is not available yet.');
            }

            // Only the node that hosts this job's server may report on it.
            if ($job->server->node_id !== $node->id) {
                throw new HttpForbiddenException('You do not have permission to access that job.');
            }

            if ($job->elytra_job_id !== null && !hash_equals($job->elytra_job_id, $elytraJobId)) {
                throw new HttpException(Response::HTTP_SERVICE_UNAVAILABLE, 'Elytra job identities do not match.');
            }

            if (!hash_equals($job->job_type, (string) $statusData['job_type'])) {
                throw new HttpException(Response::HTTP_SERVICE_UNAVAILABLE, 'Elytra job type does not match the stored request.');
            }

            if ($job->elytra_job_id === null) {
                $claimedByAnotherJob = ElytraJob::query()
                    ->where('elytra_job_id', $elytraJobId)
                    ->where('id', '!=', $job->getKey())
                    ->exists();
                if ($claimedByAnotherJob) {
                    throw new HttpException(Response::HTTP_SERVICE_UNAVAILABLE, 'Elytra daemon job identity is already bound.');
                }

                // This is the expected early-callback path: bind the daemon ID while holding the
                // same row lock used for all following state changes.
                $job->elytra_job_id = $elytraJobId;
            }

            $sequence = $statusData['sequence'] ?? null;
            if ($sequence !== null && $job->callback_sequence !== null && $sequence <= $job->callback_sequence) {
                Log::debug('Ignoring stale Elytra job callback', [
                    'job_id' => $job->uuid,
                    'sequence' => $sequence,
                    'last_sequence' => $job->callback_sequence,
                ]);

                return;
            }

            $currentStatus = $job->status;
            if ($job->isCompleted()) {
                Log::debug('Ignoring duplicate callback for terminal Elytra job', [
                    'job_id' => $job->uuid,
                    'current_status' => $currentStatus,
                ]);

                return;
            }

            [$newStatus, $successful] = $this->canonicalizeCallbackStatus($statusData);
            $statusData['status'] = $newStatus;
            $statusData['successful'] = $successful;

            $errorMessage = $newStatus === ElytraJob::STATUS_FAILED
                ? ($statusData['error_message'] ?? 'Unknown error')
                : null;
            if ($errorMessage && str_starts_with($job->job_type, 'backup_')) {
                $errorMessage = 'Backup operation failed. Please contact an administrator for details.';
            }

            if (in_array($newStatus, [ElytraJob::STATUS_COMPLETED, ElytraJob::STATUS_FAILED, ElytraJob::STATUS_CANCELLED], true)) {
                // All operation-specific database effects happen first. Any exception rolls them
                // back and leaves this job retryable because the terminal marker is written last.
                $this->getJobHandler($job->job_type)->processStatusUpdate($job, $statusData);

                $job->update([
                    'elytra_job_id' => $job->elytra_job_id,
                    'status' => $newStatus,
                    'progress' => $successful ? 100 : ($statusData['progress'] ?? $job->progress),
                    'status_message' => $statusData['message'] ?? ($successful ? 'Completed successfully' : ucfirst($newStatus)),
                    'error_message' => $successful || $newStatus === ElytraJob::STATUS_CANCELLED ? null : $errorMessage,
                    'callback_sequence' => $sequence ?? $job->callback_sequence,
                    'next_retry_at' => null,
                    'completed_at' => CarbonImmutable::now(),
                ]);
            } else {
                $job->update([
                    'elytra_job_id' => $job->elytra_job_id,
                    'status' => $newStatus,
                    'progress' => $statusData['progress'] ?? $job->progress,
                    'status_message' => $statusData['message'] ?? null,
                    'error_message' => $errorMessage,
                    'callback_sequence' => $sequence ?? $job->callback_sequence,
                ]);
            }

            Log::info('Elytra job status updated', [
                'job_id' => $job->uuid,
                'elytra_job_id' => $elytraJobId,
                'job_type' => $job->job_type,
                'old_status' => $currentStatus,
                'new_status' => $newStatus,
                'sequence' => $sequence,
            ]);

            // Elytra publishes live backup events directly on the server
            // websocket. Durable Panel state is the recovery source and the UI
            // polls it while a job is active. Do not attempt a second Panel-side
            // publish here: Server has no events() transport, and the historical
            // call was a swallowed no-op in production.
        });
    }

    public function getJobHandler(string $jobType): Job
    {
        if (!isset($this->jobHandlers[$jobType])) {
            throw new \Exception("No handler registered for job type: {$jobType}");
        }

        return $this->jobHandlers[$jobType];
    }
}

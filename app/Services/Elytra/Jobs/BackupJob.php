<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Elytra\Jobs;

use Ramsey\Uuid\Uuid;
use Carbon\CarbonImmutable;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Contracts\Elytra\Job;
use Illuminate\Support\Facades\Validator;
use Pterodactyl\Models\BackupRepositoryState;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Contracts\Elytra\PreparesJobData;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Services\Backups\ServerStateService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Services\Schedules\ScheduleRunService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Pterodactyl\Transformers\Api\Client\BackupTransformer;
use Pterodactyl\Services\Backups\BackupIntegrityStatusService;
use Pterodactyl\Exceptions\Service\Backup\BackupLockedException;
use Pterodactyl\Exceptions\Service\Backup\BackupOperationConflictException;

class BackupJob implements Job, PreparesJobData
{
    public function __construct(
        private ServerStateService $serverStateService,
        private BackupTransformer $backupTransformer,
        private BackupIntegrityStatusService $backupIntegrityStatusService,
    ) {
    }

    public static function getSupportedJobTypes(): array
    {
        return ['backup_create', 'backup_delete', 'backup_bulk_delete', 'backup_restore', 'backup_delete_all', 'backup_prune', 'backup_integrity'];
    }

    public function getRequiredPermissions(string $operation): array
    {
        return match ($operation) {
            // Abstract verbs used by the read/cancel job endpoints.
            'index' => [Permission::ACTION_BACKUP_READ],
            'show' => [Permission::ACTION_BACKUP_READ],
            'cancel' => [Permission::ACTION_BACKUP_DELETE],
            // Concrete operations submitted via job_data.operation. Each destructive operation
            // requires its own permission — holding backup.create must NOT grant delete/restore,
            // which the panel gates separately everywhere else.
            'create' => [Permission::ACTION_BACKUP_CREATE],
            'delete', 'bulk_delete', 'delete_all', 'prune' => [Permission::ACTION_BACKUP_DELETE],
            'restore' => [Permission::ACTION_BACKUP_RESTORE],
            'integrity' => [Permission::ACTION_BACKUP_READ],
            // Unknown/missing operation maps to no permission, so the caller fails closed.
            default => [],
        };
    }

    public function validateJobData(array $jobData): array
    {
        $rules = match ($jobData['operation'] ?? '') {
            'create' => [
                'operation' => 'required|string|in:create',
                'adapter' => 'nullable|string|in:rustic_local,rustic_s3',
                'ignored' => 'nullable|string',
                'name' => 'nullable|string|max:255',
                'is_automatic' => 'nullable|boolean',
                'is_locked' => 'nullable|boolean',
                'schedule_run_id' => 'nullable|integer',
            ],
            'delete' => [
                'operation' => 'required|string|in:delete',
                'backup_uuid' => 'required|string|uuid',
                'snapshot_id' => 'nullable|string',
            ],
            'bulk_delete' => [
                'operation' => 'required|string|in:bulk_delete',
                'groups' => 'required|array',
                'groups.*.adapter_type' => 'required|string|in:rustic_local,rustic_s3',
                'groups.*.backups' => 'required|array',
                // A UUID may occur only once across the complete batch. Elytra
                // reports one result per UUID, so accepting duplicates would
                // make a valid daemon completion impossible to reconcile.
                'groups.*.backups.*.backup_uuid' => 'required|string|uuid|distinct',
                // Failed backup rows legitimately have no Rustic snapshot. Elytra
                // treats an empty identifier as an already-absent artifact, while
                // submitBulkDeleteJob verifies successful rows have a real target.
                'groups.*.backups.*.snapshot_id' => 'nullable|string|max:64',
            ],
            'restore' => [
                'operation' => 'required|string|in:restore',
                'backup_uuid' => 'required|string|uuid',
                'snapshot_id' => 'nullable|string',
                'truncate_directory' => 'boolean',
            ],
            'delete_all' => [
                'operation' => 'required|string|in:delete_all',
            ],
            'prune' => [
                'operation' => 'required|string|in:prune',
                'adapter' => 'required|string|in:rustic_local,rustic_s3',
            ],
            'integrity' => [
                'operation' => 'required|string|in:integrity',
                'mode' => 'required|string|in:index,subset-5,full',
            ],
            default => throw ValidationException::withMessages(['job_data.operation' => 'A supported backup operation is required.']),
        };

        $validator = Validator::make($jobData, $rules);

        return $validator->validate();
    }

    public function prepareJobData(Server $server, array $jobData): array
    {
        if (($jobData['operation'] ?? null) !== 'delete_all') {
            return $jobData;
        }

        $jobData['backups'] = $this->snapshotDeleteAllTargets($server);

        return $jobData;
    }

    public function submitToElytra(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;
        $operation = $jobData['operation'];

        return match ($operation) {
            'create' => $this->submitCreateJob($server, $job, $elytraRepository),
            'delete' => $this->submitDeleteJob($server, $job, $elytraRepository),
            'bulk_delete' => $this->submitBulkDeleteJob($server, $job, $elytraRepository),
            'restore' => $this->submitRestoreJob($server, $job, $elytraRepository),
            'delete_all' => $this->submitDeleteAllJob($server, $job, $elytraRepository),
            'prune' => $this->submitPruneJob($server, $job, $elytraRepository),
            'integrity' => $this->submitIntegrityJob($server, $job, $elytraRepository),
            default => throw new \Exception("Unsupported backup operation: {$operation}"),
        };
    }

    public function cancelOnElytra(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): void
    {
        if (!$job->elytra_job_id) {
            throw new \Exception('No Elytra job ID to cancel');
        }

        $elytraRepository->setServer($server)->cancelJob($job->elytra_job_id);
    }

    public function processStatusUpdate(ElytraJob $job, array $statusData): void
    {
        $successful = $statusData['successful'] ?? false;
        // Derive the operation from the job's own stored data, never from the daemon-supplied
        // status body. Trusting the request `job_type` previously let a caller choose which
        // destructive completion handler ran (e.g. force `delete_all`) regardless of what the
        // job actually was.
        $jobType = $job->job_type;
        $operation = $job->job_data['operation'] ?? $this->getOperationFromJobType($jobType);

        Log::debug('processStatusUpdate called', [
            'job_id' => $job->id,
            'job_type' => $jobType,
            'operation' => $operation,
            'successful' => $successful,
            'has_repository_size' => isset($statusData['repository_size']),
        ]);

        match ($operation) {
            'create' => $this->handleCreateCompletion($job, $statusData),
            'delete' => $this->handleDeleteCompletion($job, $statusData),
            'bulk_delete' => $this->handleBulkDeleteCompletion($job, $statusData),
            'restore' => $this->handleRestoreCompletion($job, $statusData),
            'delete_all' => $this->handleDeleteAllCompletion($job, $statusData),
            'prune' => $this->handlePruneCompletion($job, $statusData),
            'integrity' => $this->handleIntegrityCompletion($job, $statusData),
            default => throw new \UnexpectedValueException("Unknown backup operation for status update: {$operation}"),
        };
    }

    public function formatJobResponse(ElytraJob $job): array
    {
        $jobData = $job->job_data;
        $operation = $jobData['operation'] ?? 'unknown';

        $response = [
            'operation' => $operation,
            // Always expose the UUID. For `create` the Backup model row only
            // exists once the daemon finishes, so callers (e.g. the panel UI
            // hydrating in-flight jobs on cold load) need the UUID to track
            // the job even before any model exists.
            'backup_uuid' => $jobData['backup_uuid'] ?? null,
        ];

        if (isset($jobData['backup_uuid'])) {
            $server = $job->server;
            $backup = $server->relationLoaded('backups')
                ? $server->backups->firstWhere('uuid', $jobData['backup_uuid'])
                : $server->backups()->where('uuid', $jobData['backup_uuid'])->first();
            if ($backup) {
                $response['backup'] = $this->backupTransformer->transform($backup);
            }
        }

        match ($operation) {
            'create' => $response = array_merge($response, [
                'adapter' => $jobData['adapter'] ?? null,
                'ignored' => $jobData['ignored'] ?? null,
                'name' => $jobData['name'] ?? null,
            ]),
            'restore' => $response = array_merge($response, [
                'truncate_directory' => $jobData['truncate_directory'] ?? false,
            ]),
            'integrity' => $response = array_merge($response, [
                'mode' => $jobData['mode'],
                'result' => $job->result_data,
            ]),
            default => null,
        };

        return $response;
    }

    private function submitCreateJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;

        // Normally prepared by ElytraJobService before the first network attempt. Keep this
        // fallback for older callers while persisting every generated value before submitting.
        $jobData['backup_uuid'] = $jobData['backup_uuid'] ?? $this->generateBackupUuid();
        $jobData['name'] = $jobData['name'] ?? $this->generateBackupName();
        $jobData['ignored'] = $jobData['ignored'] ?? '';
        $jobData['adapter'] = $jobData['adapter'] ?? Backup::ADAPTER_RUSTIC_LOCAL;
        $job->update(['job_data' => $jobData]);
        $backupUuid = $jobData['backup_uuid'];

        $elytraJobData = [
            'server_id' => $server->uuid,
            'backup_uuid' => $backupUuid,
            'name' => $jobData['name'],
            'ignore' => $jobData['ignored'],
            'adapter_type' => $jobData['adapter'],
        ];

        Log::info('Submitting backup creation job to Elytra', [
            'server_id' => $server->id,
            'backup_uuid' => $backupUuid,
            'job_data' => $elytraJobData,
        ]);

        $response = $elytraRepository->setServer($server)->createJob('backup_create', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function submitDeleteJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;
        $backup = $server->backups()->where('uuid', $jobData['backup_uuid'])->firstOrFail();
        if ($backup->is_locked) {
            throw new BackupLockedException();
        }

        $elytraJobData = [
            'server_id' => $server->uuid,
            'backup_uuid' => $backup->uuid,
            'snapshot_id' => $backup->snapshot_id,
            'adapter_type' => $backup->getElytraAdapterType(),
        ];

        $response = $elytraRepository->setServer($server)->createJob('backup_delete', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function submitBulkDeleteJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;
        $requestedBackupUuids = [];

        foreach ($jobData['groups'] as $group) {
            foreach ($group['backups'] as $backup) {
                $requestedBackupUuids[] = $backup['backup_uuid'];
            }
        }

        $backups = $server->backups()
            ->whereIn('uuid', array_unique($requestedBackupUuids))
            ->get()
            ->keyBy('uuid');
        $trustedGroups = [];

        foreach ($requestedBackupUuids as $backupUuid) {
            $backup = $backups->get($backupUuid);
            if (!$backup) {
                throw (new ModelNotFoundException())->setModel(Backup::class, [$backupUuid]);
            }
            if ($backup->is_locked) {
                throw new BackupLockedException();
            }
            if ($backup->is_successful && !$this->isAcceptedRusticSnapshotIdentifier($backup->snapshot_id)) {
                // This is a deterministic local-data failure, not an ambiguous
                // daemon response: do not leave the durable job retrying forever.
                throw new \LogicException("Successful backup {$backup->uuid} does not have a valid Rustic snapshot identifier.");
            }

            $trustedGroups[$backup->getElytraAdapterType()][] = [
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => (string) $backup->snapshot_id,
            ];
        }

        $groups = [];
        foreach ($trustedGroups as $adapterType => $groupBackups) {
            $groups[] = [
                'adapter_type' => $adapterType,
                'backups' => $groupBackups,
            ];
        }

        $elytraJobData = [
            'server_id' => $server->uuid,
            'operation' => 'bulk_delete',
            'groups' => $groups,
        ];

        $response = $elytraRepository->setServer($server)->createJob('backup_bulk_delete', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function submitRestoreJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;
        $backup = $server->backups()->where('uuid', $jobData['backup_uuid'])->firstOrFail();

        // Rustic restores are handled entirely by the daemon, so no panel-generated
        // download URL is required.
        $elytraJobData = [
            'server_id' => $server->uuid,
            'backup_uuid' => $backup->uuid,
            'snapshot_id' => $backup->snapshot_id,
            'adapter_type' => $backup->getElytraAdapterType(),
            'truncate_directory' => $jobData['truncate_directory'] ?? false,
            'download_url' => $jobData['download_url'] ?? null,
        ];

        $response = $elytraRepository->setServer($server)->createJob('backup_restore', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function submitPruneJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $jobData = $job->job_data;

        $elytraJobData = [
            'server_id' => $server->uuid,
            'adapter_type' => $jobData['adapter'],
        ];

        $response = $elytraRepository->setServer($server)->createJob('backup_prune', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function submitIntegrityJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $response = $elytraRepository->setServer($server)->createJob('backup_integrity', [
            'server_id' => $server->uuid,
            'mode' => $job->job_data['mode'],
        ], $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    private function handleCreateCompletion(ElytraJob $job, array $statusData): void
    {
        $jobData = $job->job_data;
        $backupUuid = $jobData['backup_uuid'] ?? null;

        if (!$backupUuid) {
            Log::error('No backup UUID in job data for completed backup job', ['job_id' => $job->id]);

            return;
        }

        if ($statusData['successful']) {
            // Serialize the successful snapshot record with create admission
            // and delete-all target capture. The durable job is still active at
            // this point, so delete-all will either run wholly before or wholly
            // after this backup becomes visible.
            $server = Server::query()->whereKey($job->server_id)->lockForUpdate()->firstOrFail();
            $actualAdapter = $this->validatedCreateCompletionAdapter($jobData, $statusData);
            $snapshotId = $statusData['snapshot_id'] ?? null;
            if (!$this->isCanonicalRusticSnapshotId($snapshotId)) {
                throw new \UnexpectedValueException('A successful Rustic backup callback must contain a canonical snapshot_id.');
            }

            $backupData = [
                'server_id' => $server->id,
                'uuid' => $backupUuid,
                'name' => $jobData['name'] ?? $this->generateBackupName(),
                'ignored_files' => $this->parseIgnoredFiles($jobData['ignored'] ?? ''),
                'disk' => $actualAdapter,
                'is_successful' => true,
                'is_locked' => $jobData['is_locked'] ?? false,
                'is_automatic' => $jobData['is_automatic'] ?? false,
                'checksum' => ($statusData['checksum_type'] ?? 'sha1') . ':' . ($statusData['checksum'] ?? ''),
                'bytes' => $statusData['size'] ?? 0,
                'snapshot_id' => $snapshotId,
                'completed_at' => CarbonImmutable::now(),
            ];

            $serverState = null;
            try {
                $serverState = $this->serverStateService->captureServerState($server);
            } catch (\Exception $e) {
                Log::warning('Could not capture server state for backup', [
                    'backup_uuid' => $backupUuid,
                    'error' => $e->getMessage(),
                ]);
            }

            if ($serverState) {
                $backupData['server_state'] = $serverState;
            }

            $backup = Backup::create($backupData);

            // Creating the state even when Elytra could not calculate a size is
            // intentional. A newly observed repository starts with an unknown
            // maintenance baseline rather than being reported as clean merely
            // because both generation counters default to zero.
            $this->recordRepositorySizes(
                $server,
                isset($statusData['repository_size'])
                    ? [$actualAdapter => (int) $statusData['repository_size']]
                    : [],
                [$actualAdapter],
            );

            Log::info('Backup record created successfully (rustic)', [
                'backup_id' => $backup->id,
                'backup_uuid' => $backup->uuid,
                'disk' => $backup->disk,
                'repository_size_mb' => isset($statusData['repository_size'])
                    ? round($statusData['repository_size'] / 1024 / 1024, 2)
                    : null,
            ]);

            if ($backup->is_automatic) {
                // A server with an explicit per-server limit rotates against the
                // *total* backup count (deleting the oldest unlocked backups,
                // automatic or manual). Otherwise fall back to the global,
                // automatic-only safety cap.
                $rotationMaxBackupId = isset($jobData['rotation_max_backup_id'])
                    ? max(0, (int) $jobData['rotation_max_backup_id'])
                    : null;
                if ($server->hasBackupCountLimit()) {
                    $this->pruneBackupsForServerLimit(
                        $server,
                        $backup,
                        $job->uuid,
                        $rotationMaxBackupId,
                        $job->created_at,
                    );
                } else {
                    $this->pruneOldAutomaticBackups(
                        $server,
                        $backup,
                        $job->uuid,
                        $rotationMaxBackupId,
                        $job->created_at,
                    );
                }
            }
        } else {
            Log::error('Backup job failed', [
                'backup_uuid' => $backupUuid,
                'error' => $statusData['error_message'] ?? 'Unknown error',
                'job_id' => $job->id,
            ]);
        }

        $scheduleRunId = $jobData['schedule_run_id'] ?? null;
        if ($scheduleRunId === null) {
            return;
        }

        $runService = app(ScheduleRunService::class);
        $run = ScheduleRun::find($scheduleRunId);
        if ($run === null) {
            return;
        }

        if ($statusData['successful'] ?? false) {
            // The Elytra job's terminal marker is intentionally persisted after all completion
            // side effects. Exclude this locked row when checking whether the run is ready.
            $runService->finalizeIfReady($scheduleRunId, $job->id);
        } else {
            $runService->markFailed(
                $run,
                $this->sanitizeBackupError($statusData['error_message'] ?? 'Backup failed'),
            );
        }
    }

    private function handleDeleteCompletion(ElytraJob $job, array $statusData): void
    {
        Log::debug('handleDeleteCompletion called', [
            'job_id' => $job->id,
            'statusData' => $statusData,
        ]);

        if ($statusData['successful']) {
            $jobData = $job->job_data;
            $backup = $job->server->backups()->where('uuid', $jobData['backup_uuid'])->first();

            if ($backup) {
                $server = $backup->server;
                $isRusticBackup = in_array($backup->disk, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3]);

                Log::debug('Backup found for deletion', [
                    'backup_uuid' => $backup->uuid,
                    'disk' => $backup->disk,
                    'is_rustic' => $isRusticBackup,
                    'has_repository_size' => isset($statusData['repository_size']),
                ]);

                $backup->delete();

                if ($isRusticBackup) {
                    $this->markRepositoryPruneRequired($server, $backup->disk);
                }

                if ($isRusticBackup && isset($statusData['repository_size'])) {
                    $this->recordRepositorySizes($server, [
                        $backup->disk => (int) $statusData['repository_size'],
                    ]);

                    Log::info('Updated repository size after backup deletion', [
                        'server_uuid' => $server->uuid,
                        'repository_size_mb' => round($statusData['repository_size'] / 1024 / 1024, 2),
                        'adapter_type' => $backup->disk,
                    ]);
                }
            }
        }
    }

    private function handleBulkDeleteCompletion(ElytraJob $job, array $statusData): void
    {
        Log::debug('handleBulkDeleteCompletion called', [
            'job_id' => $job->id,
            'statusData' => $statusData,
        ]);

        $server = $job->server;
        $results = $statusData['backups'] ?? [];

        // Completion rows are untrusted daemon input. Require one and only one
        // result for every UUID in the immutable request before applying any
        // deletion. Otherwise an omitted result could be acknowledged globally,
        // or a stray UUID could delete a backup that this job never requested.
        $requested = [];
        foreach ($job->job_data['groups'] ?? [] as $group) {
            foreach ($group['backups'] ?? [] as $backup) {
                if (isset($backup['backup_uuid'])) {
                    $requested[(string) $backup['backup_uuid']] = true;
                }
            }
        }
        $reported = [];
        foreach ($results as $result) {
            $backupUuid = $result['backup_uuid'] ?? null;
            if (!is_string($backupUuid) || !isset($requested[$backupUuid]) || isset($reported[$backupUuid])) {
                throw new \UnexpectedValueException('Elytra returned an invalid bulk backup deletion result set.');
            }
            $reported[$backupUuid] = true;
        }
        if (array_keys($reported) !== array_keys($requested)) {
            $missing = array_diff_key($requested, $reported);
            $extra = array_diff_key($reported, $requested);
            if ($missing !== [] || $extra !== []) {
                throw new \UnexpectedValueException('Elytra returned an incomplete bulk backup deletion result set.');
            }
        }

        $deletedCount = 0;
        $deletedRusticAdapters = [];
        foreach ($results as $result) {
            if (!($result['successful'] ?? false)) {
                Log::warning('Backup left in place after failed bulk deletion', [
                    'job_id' => $job->id,
                    'backup_uuid' => $result['backup_uuid'] ?? null,
                    'error' => $result['error'] ?? 'Unknown error',
                ]);
                continue;
            }

            $backupUuid = $result['backup_uuid'] ?? null;
            if (!$backupUuid) {
                continue;
            }

            $backup = $server->backups()->where('uuid', $backupUuid)->first();
            if (!$backup) {
                // Row may already be gone (e.g. a concurrent single delete); tolerate it.
                continue;
            }

            $isRusticBackup = in_array($backup->disk, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3], true);
            $backup->delete();
            if ($isRusticBackup) {
                $deletedRusticAdapters[$backup->disk] = true;
            }
            ++$deletedCount;
        }

        foreach (array_keys($deletedRusticAdapters) as $adapter) {
            // One generation represents one completed repository mutation, not one
            // snapshot. A bulk delete is pruned atomically by a single Rustic run.
            $this->markRepositoryPruneRequired($server, $adapter);
        }

        $repositorySizes = $this->repositorySizesFromStatus(
            $statusData,
            array_keys($deletedRusticAdapters),
        );
        if ($repositorySizes !== []) {
            $this->recordRepositorySizes($server, $repositorySizes);
        }

        Log::info('Bulk backup deletion completion processed', [
            'job_id' => $job->id,
            'server_uuid' => $server->uuid,
            'deleted_count' => $deletedCount,
            'reported_count' => count($results),
        ]);
    }

    private function handleRestoreCompletion(ElytraJob $job, array $statusData): void
    {
        // This handler runs inside ElytraJobService's locked completion
        // transaction, before the current job receives its terminal marker.
        // Exclude it explicitly and retain the conflict state if a different
        // durable restore is still pending/running.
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

        $backupUuid = $job->job_data['backup_uuid'] ?? null;
        $backup = $backupUuid
            ? $job->server->backups()->where('uuid', $backupUuid)->first()
            : null;
        if ($backup !== null) {
            Activity::event(($statusData['successful'] ?? false)
                ? 'server:backup.restore-complete'
                : 'server:backup.restore-failed')
                ->subject($backup, $job->server)
                ->property('name', $backup->name)
                ->log();
        }
    }

    private function handleIntegrityCompletion(ElytraJob $job, array $statusData): void
    {
        $resultKeys = ['integrity_status', 'mode', 'checked_at', 'error', 'repositories_checked'];
        $hasResult = array_intersect($resultKeys, array_keys($statusData)) !== [];

        // An integrity check can be cancelled or fail before it has inspected a
        // repository. There is no health result to persist in that case. Once
        // Elytra supplies any result field (and for every successful job), the
        // complete result contract is required so a partial callback cannot
        // overwrite a previously trustworthy health assessment.
        if (!($statusData['successful'] ?? false) && !$hasResult) {
            return;
        }

        $validator = Validator::make($statusData, [
            'integrity_status' => 'required|string|in:ok,error',
            'mode' => 'required|string|in:index,subset-5,full',
            'checked_at' => 'required|date',
            'error' => 'nullable|string|max:4000',
            'repositories_checked' => 'required|integer|min:0|max:2',
        ]);
        if ($validator->fails()) {
            throw new \UnexpectedValueException('Elytra returned an invalid backup integrity result: ' . implode(', ', $validator->errors()->all()));
        }

        $validated = $validator->validated();
        $requestedMode = $job->job_data['mode'] ?? null;
        if (!is_string($requestedMode) || !hash_equals($requestedMode, $validated['mode'])) {
            throw new \UnexpectedValueException('Elytra returned an integrity result for a different check mode.');
        }

        try {
            $checkedAt = CarbonImmutable::parse($validated['checked_at'])->utc();
        } catch (\Throwable $exception) {
            throw new \UnexpectedValueException('Elytra returned an invalid integrity check timestamp.', 0, $exception);
        }

        $result = [
            'integrity_status' => $validated['integrity_status'],
            'mode' => $validated['mode'],
            'checked_at' => $checkedAt->toIso8601String(),
            'error' => $validated['integrity_status'] === 'error' ? ($validated['error'] ?? null) : null,
            'repositories_checked' => (int) $validated['repositories_checked'],
        ];
        $job->forceFill(['result_data' => $result])->save();

        // The dedicated integrity-status callback normally writes this first.
        // The shared recorder makes the fallback race-safe and prevents a later
        // weak success from hiding a stronger failed check.
        $this->backupIntegrityStatusService->record(
            $job->server,
            $result['integrity_status'],
            $result['mode'],
            $checkedAt,
            $result['error'],
        );
    }

    private function handlePruneCompletion(ElytraJob $job, array $statusData): void
    {
        if (!($statusData['successful'] ?? false)) {
            Log::warning('Prune job failed', [
                'job_id' => $job->id,
                'error' => $statusData['error_message'] ?? 'unknown',
            ]);

            return;
        }

        $server = Server::query()->whereKey($job->server_id)->lockForUpdate()->firstOrFail();
        $adapter = $job->job_data['adapter'];
        $repositoryState = BackupRepositoryState::query()->firstOrCreate([
            'server_id' => $server->id,
            'adapter' => $adapter,
        ]);
        $now = CarbonImmutable::now();
        $targetGeneration = min(
            max(0, (int) ($job->job_data['target_prune_generation'] ?? 0)),
            (int) $repositoryState->prune_generation,
        );
        $phase = ($job->job_data['prune_phase'] ?? 'primary') === 'follow_up'
            ? 'follow_up'
            : 'primary';

        if ($phase === 'follow_up') {
            $targetDueAt = (int) ($job->job_data['target_follow_up_due_at'] ?? 0);
            $currentDueAt = $repositoryState->follow_up_prune_due_at?->getTimestamp() ?? 0;

            if ($targetDueAt > 0 && $targetDueAt === $currentDueAt) {
                // A delete racing this follow-up leaves prune_generation ahead of
                // pruned_generation. Clearing this exact old marker is safe: the
                // remaining dirty generation will receive a new primary+follow-up.
                $repositoryState->follow_up_prune_due_at = null;
            } else {
                Log::info('Prune follow-up completed for a superseded marker; preserving current due state', [
                    'job_id' => $job->id,
                    'target_follow_up_due_at' => $targetDueAt ?: null,
                    'current_follow_up_due_at' => $currentDueAt ?: null,
                ]);
            }
        } else {
            // Never clear a deletion which completed after this primary pass was
            // queued. Rustic's safe prune is two phase, so every successful primary
            // pass creates (or moves) the durable second-pass obligation.
            $repositoryState->pruned_generation = max(
                (int) $repositoryState->pruned_generation,
                $targetGeneration,
            );
            $repositoryState->follow_up_prune_due_at = $now->addHours(
                BackupRepositoryState::PRUNE_FOLLOW_UP_DELAY_HOURS,
            );
        }
        $repositoryState->last_pruned_at = $now;
        if (isset($statusData['repository_size'])) {
            $repositoryState->repository_bytes = (int) $statusData['repository_size'];
        }
        $repositoryState->save();

        if (isset($statusData['repository_size'])) {
            $this->syncServerRepositoryBytes($server);
        } else {
            // Repository-size reporting is best-effort observability. The prune
            // itself succeeded and must still advance its captured generation.
            Log::warning('Prune completed without repository_size', ['job_id' => $job->id]);
        }

        Log::info('Repository pruned, updated maintenance state', [
            'server_uuid' => $server->uuid,
            'adapter' => $adapter,
            'phase' => $phase,
            'target_prune_generation' => $targetGeneration,
            'follow_up_prune_due_at' => $repositoryState->follow_up_prune_due_at?->toIso8601String(),
            'repository_size_mb' => isset($statusData['repository_size'])
                ? round($statusData['repository_size'] / 1024 / 1024, 2)
                : null,
        ]);
    }

    private function submitDeleteAllJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $backups = $this->persistLegacyDeleteAllTargets($server, $job);
        $rusticBackups = array_values(array_filter(
            $backups,
            fn (array $backup) => in_array(
                $backup['adapter'] ?? null,
                [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3],
                true,
            ),
        ));

        $elytraJobData = [
            'server_id' => $server->uuid,
            // Failed rows from retired, non-Rustic adapters are captured for
            // Panel metadata cleanup but must never be presented to Elytra as
            // Rustic repository evidence.
            'backups' => $rusticBackups,
        ];

        $response = $elytraRepository->setServer($server)->createJob('backup_delete_all', $elytraJobData, $job->uuid);

        return $response['job_id'] ?? throw new \UnexpectedValueException('No job ID returned from Elytra');
    }

    /**
     * Rows queued by older Panel code do not contain a target snapshot. Resolve that legacy case
     * exactly once while holding the durable row lock, and persist it before network I/O.
     */
    private function persistLegacyDeleteAllTargets(Server $server, ElytraJob $job): array
    {
        return DB::transaction(function () use ($server, $job): array {
            $locked = ElytraJob::query()->whereKey($job->id)->lockForUpdate()->firstOrFail();
            $jobData = $locked->job_data;

            if (!array_key_exists('backups', $jobData)) {
                $jobData['backups'] = $this->snapshotDeleteAllTargets($server);
                $locked->update(['job_data' => $jobData]);
            }

            $targetUuids = collect($jobData['backups'])
                ->pluck('uuid')
                ->filter(fn ($uuid) => is_string($uuid) && $uuid !== '')
                ->unique();
            if ($targetUuids->isNotEmpty() && $server->backups()
                ->whereIn('uuid', $targetUuids)
                ->where('is_locked', true)
                ->exists()) {
                // Re-check immediately before daemon submission so a backup
                // locked after the request snapshot was captured stays protected.
                throw new BackupLockedException();
            }

            $job->setRawAttributes($locked->getAttributes(), true);

            return $jobData['backups'];
        });
    }

    private function snapshotDeleteAllTargets(Server $server): array
    {
        if ($server->backups()
            ->whereNotIn('disk', [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3])
            ->where('is_successful', true)
            ->exists()) {
            // Elytra's delete-all operation destroys Rustic repositories after
            // forgetting the captured snapshots. A successful legacy adapter
            // row may still own an archive outside the Rustic repository and
            // cannot safely be claimed as deleted by this operation. Failed
            // legacy metadata has no usable backup and is cleaned up only after
            // the authoritative Rustic purge succeeds.
            throw new BackupOperationConflictException('Cannot delete all backups while this server has successful backups using a legacy storage adapter that is now retired. Remove those legacy artifacts with the version that created them, then remove their metadata before retrying.');
        }

        if ($server->backups()->where('is_locked', true)->exists()) {
            throw new BackupLockedException();
        }

        return $server->backups()
            ->orderBy('id')
            ->get(['uuid', 'disk', 'snapshot_id', 'checksum'])
            ->map(fn (Backup $backup) => [
                'uuid' => $backup->uuid,
                'adapter' => $backup->disk,
                'snapshot_id' => $backup->snapshot_id,
                'checksum' => $backup->checksum,
            ])
            ->values()
            ->all();
    }

    private function handleDeleteAllCompletion(ElytraJob $job, array $statusData): void
    {
        if ($statusData['successful']) {
            $server = $job->server;
            $targetUuids = collect($job->job_data['backups'] ?? [])
                ->pluck('uuid')
                ->filter(fn ($uuid) => is_string($uuid) && $uuid !== '')
                ->unique()
                ->values();

            // Delete only the immutable request snapshot. A backup created while this daemon job
            // was running was never deleted remotely and must not be orphaned from the Panel.
            $deletedCount = $targetUuids->isEmpty()
                ? 0
                : $server->backups()->whereIn('uuid', $targetUuids)->delete();

            if (isset($statusData['repository_size'])) {
                $server->update(['repository_backup_bytes' => $statusData['repository_size']]);
            } elseif (!$server->backups()->exists()) {
                $server->update(['repository_backup_bytes' => 0]);
            }

            if (!$server->backups()->exists()) {
                BackupRepositoryState::query()->where('server_id', $job->server_id)->delete();
            }

            Log::info('All backups deleted successfully', [
                'server_uuid' => $server->uuid,
                'deleted_count' => $deletedCount,
            ]);
        }
    }

    private function getOperationFromJobType(string $jobType): string
    {
        return match ($jobType) {
            'backup_create' => 'create',
            'backup_delete' => 'delete',
            'backup_bulk_delete' => 'bulk_delete',
            'backup_restore' => 'restore',
            'backup_delete_all' => 'delete_all',
            'backup_prune' => 'prune',
            'backup_integrity' => 'integrity',
            default => 'unknown',
        };
    }

    /**
     * Record that a successful Rustic snapshot deletion left repository cleanup
     * work. The atomic increment cannot lose a concurrent completion callback.
     */
    private function markRepositoryPruneRequired(Server $server, string $adapter): void
    {
        // Serialize state creation and increment against other callbacks and
        // prune submissions for this server.
        Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();
        $state = BackupRepositoryState::query()->firstOrCreate([
            'server_id' => $server->id,
            'adapter' => $adapter,
        ]);
        $state->increment('prune_generation');
    }

    /**
     * Persist physical repository sizes by adapter and refresh the legacy
     * server-wide scalar from the complete set of known adapter values.
     *
     * @param array<string, int> $sizes
     * @param string[] $ensureAdapters
     */
    private function recordRepositorySizes(Server $server, array $sizes, array $ensureAdapters = []): void
    {
        $supported = [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3];
        $adapters = array_values(array_unique(array_merge($ensureAdapters, array_keys($sizes))));
        $adapters = array_values(array_intersect($adapters, $supported));

        if ($adapters === []) {
            return;
        }

        $lockedServer = Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();
        foreach ($adapters as $adapter) {
            $state = BackupRepositoryState::query()->firstOrCreate([
                'server_id' => $lockedServer->id,
                'adapter' => $adapter,
            ]);
            if (array_key_exists($adapter, $sizes)) {
                $state->update(['repository_bytes' => max(0, (int) $sizes[$adapter])]);
            }
        }

        if ($sizes !== []) {
            $this->syncServerRepositoryBytes($lockedServer);
            $server->repository_backup_bytes = $lockedServer->repository_backup_bytes;
        }
    }

    /**
     * Accept the new per-adapter callback map while retaining compatibility with
     * an older daemon's scalar when a bulk operation touched exactly one adapter.
     * A scalar can never be assigned safely to a mixed-adapter batch.
     *
     * @param string[] $affectedAdapters
     *
     * @return array<string, int>
     */
    private function repositorySizesFromStatus(array $statusData, array $affectedAdapters): array
    {
        $affectedAdapters = array_values(array_unique($affectedAdapters));
        $sizes = [];

        foreach (($statusData['repository_sizes'] ?? []) as $adapter => $bytes) {
            if (in_array($adapter, $affectedAdapters, true) && is_numeric($bytes) && (int) $bytes >= 0) {
                $sizes[$adapter] = (int) $bytes;
            }
        }

        if ($sizes === [] && count($affectedAdapters) === 1 && isset($statusData['repository_size'])) {
            $sizes[$affectedAdapters[0]] = (int) $statusData['repository_size'];
        }

        return $sizes;
    }

    private function syncServerRepositoryBytes(Server $server): void
    {
        $total = $server->calculatedRepositoryBackupBytes();
        if ((int) $server->repository_backup_bytes !== $total) {
            $server->update(['repository_backup_bytes' => $total]);
        }
    }

    private function generateBackupUuid(): string
    {
        return (string) \Illuminate\Support\Str::uuid();
    }

    private function generateBackupName(): string
    {
        return 'Backup at ' . now()->format('Y-m-d Hi');
    }

    private function validatedCreateCompletionAdapter(array $jobData, array $statusData): string
    {
        $supported = [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3];
        $expected = $jobData['adapter'] ?? null;
        $reported = $statusData['adapter'] ?? null;

        if (!is_string($expected) || !in_array($expected, $supported, true)) {
            throw new \UnexpectedValueException('Backup creation job does not contain a valid adapter.');
        }
        if (!is_string($reported) || !in_array($reported, $supported, true)) {
            throw new \UnexpectedValueException('Successful backup callback does not contain a valid adapter.');
        }
        if ($reported !== $expected) {
            throw new \UnexpectedValueException('Successful backup callback adapter does not match the requested adapter.');
        }

        return $expected;
    }

    private function isCanonicalRusticSnapshotId(mixed $snapshotId): bool
    {
        return is_string($snapshotId) && preg_match('/\A[0-9a-f]{64}\z/', $snapshotId) === 1;
    }

    private function isAcceptedRusticSnapshotIdentifier(mixed $snapshotId): bool
    {
        if (!is_string($snapshotId) || $snapshotId === '') {
            return false;
        }

        // Existing records may contain a unique eight-character Rustic prefix or
        // the canonical backup UUID used by the historical Panel integration.
        return preg_match('/\A(?:[0-9a-f]{8}|[0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\z/', $snapshotId) === 1;
    }

    private function parseIgnoredFiles(string $ignored): array
    {
        if (empty($ignored)) {
            return [];
        }

        $files = array_filter(
            array_map('trim', explode("\n", $ignored)),
            fn ($line) => !empty($line)
        );

        return array_values($files);
    }

    /**
     * Prune backups for a server that has an explicit per-server backup limit.
     *
     * Unlike the global automatic-only cap, this keeps the *total* number of
     * successful backups within the server's configured limit. Locked backups are
     * never deleted; only the oldest unlocked backups (automatic or manual) are
     * rotated out to make room. This is what enforces the limit an admin sets on
     * the server while still honouring a lock as a "keep forever" signal.
     *
     * The backup that just triggered this rotation is never itself a deletion
     * candidate, guarding against a lock/unlock race leaving it as the only
     * unlocked backup and getting deleted moments after it was created.
     */
    private function pruneBackupsForServerLimit(
        Server $server,
        Backup $justCreated,
        string $completionRequestId,
        ?int $rotationMaxBackupId,
        CarbonImmutable $admittedAt,
    ): void {
        if (!$server->hasBackupCountLimit()) {
            return;
        }

        $limit = $server->backup_limit;
        $activeDeletionTargets = $this->activeDeletionTargetUuids($server);
        $successfulCount = $server->backups()->where('is_successful', true)->count();
        $activeDeletionCount = $activeDeletionTargets === []
            ? 0
            : $server->backups()
                ->where('is_successful', true)
                ->whereIn('uuid', $activeDeletionTargets)
                ->count();
        $effectiveSuccessfulCount = $successfulCount - $activeDeletionCount;

        if ($effectiveSuccessfulCount <= $limit) {
            return;
        }

        $excessCount = $effectiveSuccessfulCount - $limit;

        $oldBackups = $server->backups()
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->where('id', '!=', $justCreated->id)
            // Do not rotate a backup produced by another create that was still
            // in flight when this job reserved capacity. This gives concurrent
            // automatic creates distinct old candidates rather than allowing
            // the second completion to delete the first one's fresh snapshot.
            ->when(
                $rotationMaxBackupId !== null,
                fn ($query) => $query->where('id', '<=', $rotationMaxBackupId),
                // Compatibility for an automatic job queued by an older Panel
                // immediately before this release was deployed.
                fn ($query) => $query->where('created_at', '<=', $admittedAt),
            )
            ->when($activeDeletionTargets !== [], fn ($query) => $query->whereNotIn('uuid', $activeDeletionTargets))
            ->orderBy('created_at', 'asc')
            ->limit($excessCount)
            ->get();

        if ($oldBackups->isEmpty()) {
            return;
        }

        $queuedDeletions = $this->queueBackupDeletions($server, $oldBackups, $completionRequestId);

        Log::info('Per-server backup limit pruning completed', [
            'server_id' => $server->id,
            'backup_limit' => $limit,
            'successful_count' => $successfulCount,
            'active_deletion_count' => $activeDeletionCount,
            'excess_count' => $excessCount,
            'queued_deletions' => $queuedDeletions,
        ]);
    }

    /**
     * Prune old automatic backups for a server if the count exceeds the configured limit.
     * Only unlocked automatic backups count toward the limit. Locked backups are preserved indefinitely.
     * This ensures users don't accumulate hundreds of automatic backups without manual intervention.
     *
     * Used as the fallback for servers that do not have an explicit per-server backup limit.
     *
     * The backup that just triggered this rotation is excluded from the deletion
     * candidates so it can never be pruned immediately after being created.
     */
    private function pruneOldAutomaticBackups(
        Server $server,
        Backup $justCreated,
        string $completionRequestId,
        ?int $rotationMaxBackupId,
        CarbonImmutable $admittedAt,
    ): void {
        $limit = config('backups.automatic_backup_limit', 32);

        if ($limit <= 0) {
            return;
        }

        $activeDeletionTargets = $this->activeDeletionTargetUuids($server);
        $unlockedAutomaticBackupCount = $server->backups()
            ->where('is_automatic', true)
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->count();
        $activeAutomaticDeletionCount = $activeDeletionTargets === []
            ? 0
            : $server->backups()
                ->where('is_automatic', true)
                ->where('is_successful', true)
                ->where('is_locked', false)
                ->whereIn('uuid', $activeDeletionTargets)
                ->count();
        $effectiveAutomaticBackupCount = $unlockedAutomaticBackupCount - $activeAutomaticDeletionCount;

        if ($effectiveAutomaticBackupCount <= $limit) {
            return;
        }

        $excessCount = $effectiveAutomaticBackupCount - $limit;

        $oldBackups = $server->backups()
            ->where('is_automatic', true)
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->where('id', '!=', $justCreated->id)
            ->when(
                $rotationMaxBackupId !== null,
                fn ($query) => $query->where('id', '<=', $rotationMaxBackupId),
                fn ($query) => $query->where('created_at', '<=', $admittedAt),
            )
            ->when($activeDeletionTargets !== [], fn ($query) => $query->whereNotIn('uuid', $activeDeletionTargets))
            ->orderBy('created_at', 'asc')
            ->limit($excessCount)
            ->get();

        if ($oldBackups->isEmpty()) {
            return;
        }

        $deletedCount = $this->queueBackupDeletions($server, $oldBackups, $completionRequestId);

        $lockedCount = $server->backups()
            ->where('is_automatic', true)
            ->where('is_successful', true)
            ->where('is_locked', true)
            ->count();

        Log::info('Automatic backup pruning completed', [
            'server_id' => $server->id,
            'unlocked_automatic_backup_count' => $unlockedAutomaticBackupCount,
            'active_automatic_deletion_count' => $activeAutomaticDeletionCount,
            'locked_automatic_backup_count' => $lockedCount,
            'limit' => $limit,
            'queued_deletions' => $deletedCount,
        ]);
    }

    /**
     * Persist Elytra deletion jobs for the given backups. The child jobs are part of the
     * completion transaction, but their daemon submissions are deferred until after commit.
     * The deterministic request UUID prevents duplicate callbacks/concurrent rotations from
     * issuing the same automatic deletion more than once.
     *
     * Deletions are submitted through the ElytraJobService (exactly like a manual
     * delete) rather than via the raw ElytraRepository. This creates a tracked
     * ElytraJob whose elytra_job_id the daemon's completion callback is matched
     * against — that callback is what runs handleDeleteCompletion() and actually
     * removes the backup row from the panel. Calling the repository directly would
     * delete the snapshot on the daemon but leave an orphaned panel row behind
     * (the backup would reappear on refresh).
     */
    private function queueBackupDeletions(
        Server $server,
        \Illuminate\Support\Collection $backups,
        string $completionRequestId,
    ): int {
        // Resolved lazily to avoid a constructor circular dependency: ElytraJobService
        // discovers this handler during its own construction.
        $jobService = app(ElytraJobService::class);

        // Automatic rotation has no authenticated actor, so attribute it to the
        // server owner for the tracked ElytraJob record.
        $user = $server->user;
        $queued = 0;
        $pendingJobUuids = [];

        foreach ($backups as $backup) {
            try {
                $requestId = (string) Uuid::uuid5(
                    Uuid::NAMESPACE_URL,
                    sprintf(
                        'https://pyrodactyl.dev/elytra/completions/%s/automatic-backup-delete/%s',
                        $completionRequestId,
                        $backup->uuid,
                    ),
                );
                $deleteJob = $jobService->queueJob(
                    $server,
                    'backup_delete',
                    [
                        'operation' => 'delete',
                        'backup_uuid' => $backup->uuid,
                        'snapshot_id' => $backup->snapshot_id,
                    ],
                    $user,
                    $requestId,
                );

                ++$queued;
                if ($deleteJob->status === ElytraJob::STATUS_PENDING) {
                    $pendingJobUuids[] = $deleteJob->uuid;
                }

                Log::info('Persisted backup for automatic deletion due to limit', [
                    'server_id' => $server->id,
                    'backup_uuid' => $backup->uuid,
                    'backup_name' => $backup->name,
                ]);
            } catch (\Exception $e) {
                Log::error('Failed to queue automatic backup deletion', [
                    'server_id' => $server->id,
                    'backup_uuid' => $backup->uuid,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        if ($pendingJobUuids !== []) {
            DB::afterCommit(function () use ($pendingJobUuids): void {
                $jobService = app(ElytraJobService::class);
                foreach (array_unique($pendingJobUuids) as $jobUuid) {
                    try {
                        $jobService->submitPersistedJob($jobUuid);
                    } catch (\Throwable $e) {
                        // The durable pending row is picked up by the scheduled reconciler if this
                        // immediate after-commit attempt fails or the process exits before running it.
                        Log::warning('Deferred automatic backup deletion submission failed', [
                            'job_id' => $jobUuid,
                            'error' => $e->getMessage(),
                        ]);
                    }
                }
            });
        }

        return $queued;
    }

    /** @return string[] */
    private function activeDeletionTargetUuids(Server $server): array
    {
        return ElytraJob::query()
            ->where('server_id', $server->id)
            ->whereIn('job_type', ['backup_delete', 'backup_bulk_delete'])
            ->whereIn('status', [
                ElytraJob::STATUS_PENDING,
                ElytraJob::STATUS_SUBMITTED,
                ElytraJob::STATUS_RUNNING,
            ])
            ->get(['job_type', 'job_data'])
            ->flatMap(function (ElytraJob $job): array {
                if ($job->job_type === 'backup_delete') {
                    return [$job->job_data['backup_uuid'] ?? null];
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
     * Sanitize backup error messages to prevent leaking sensitive information.
     * Never expose raw errors from backup systems as they may contain credentials or paths.
     *
     * @param string $errorMessage The raw error message from the backup system
     *
     * @return string Generic error message safe for frontend display
     */
    private function sanitizeBackupError(string $errorMessage): string
    {
        return 'Backup operation failed. Please contact an administrator for details.'; // todo: better sanitization - elllie
    }
}

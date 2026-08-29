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
use Pterodactyl\Contracts\Elytra\PreparesJobData;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Services\Backups\ServerStateService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Services\Backups\DownloadLinkService;
use Pterodactyl\Services\Schedules\ScheduleRunService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Pterodactyl\Transformers\Api\Client\BackupTransformer;

class BackupJob implements Job, PreparesJobData
{
    public function __construct(
        private ServerStateService $serverStateService,
        private BackupTransformer $backupTransformer,
        private DownloadLinkService $downloadLinkService,
    ) {
    }

    public static function getSupportedJobTypes(): array
    {
        return ['backup_create', 'backup_delete', 'backup_bulk_delete', 'backup_restore', 'backup_download', 'backup_delete_all', 'backup_prune'];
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
            'download' => [Permission::ACTION_BACKUP_DOWNLOAD],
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
                'groups.*.backups.*.backup_uuid' => 'required|string|uuid',
                'groups.*.backups.*.snapshot_id' => 'required|string',
            ],
            'restore' => [
                'operation' => 'required|string|in:restore',
                'backup_uuid' => 'required|string|uuid',
                'snapshot_id' => 'nullable|string',
                'truncate_directory' => 'boolean',
            ],
            'download' => [
                'operation' => 'required|string|in:download',
                'backup_uuid' => 'required|string|uuid',
            ],
            'delete_all' => [
                'operation' => 'required|string|in:delete_all',
            ],
            'prune' => [
                'operation' => 'required|string|in:prune',
                'adapter' => 'required|string|in:rustic_local,rustic_s3',
            ],
            default => throw new \Exception('Invalid or missing operation'),
        };

        $validator = Validator::make($jobData, $rules);

        if ($validator->fails()) {
            throw new \Exception('Invalid job data: ' . implode(', ', $validator->errors()->all()));
        }

        return $validator->validated();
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
            'download' => $this->submitDownloadJob($server, $job, $elytraRepository),
            'delete_all' => $this->submitDeleteAllJob($server, $job, $elytraRepository),
            'prune' => $this->submitPruneJob($server, $job, $elytraRepository),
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
            'download' => $this->handleDownloadCompletion($job, $statusData),
            'delete_all' => $this->handleDeleteAllCompletion($job, $statusData),
            'prune' => $this->handlePruneCompletion($job, $statusData),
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

    private function submitDownloadJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        throw new \Exception('Download jobs not yet implemented');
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

    private function handleCreateCompletion(ElytraJob $job, array $statusData): void
    {
        $jobData = $job->job_data;
        $backupUuid = $jobData['backup_uuid'] ?? null;

        if (!$backupUuid) {
            Log::error('No backup UUID in job data for completed backup job', ['job_id' => $job->id]);

            return;
        }

        if ($statusData['successful']) {
            $server = $job->server;

            $actualAdapter = $this->mapElytraAdapterToModel($statusData['adapter'] ?? 'rustic_local');
            $isRusticBackup = in_array($actualAdapter, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3]);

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
                'snapshot_id' => $statusData['snapshot_id'] ?? null,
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

            if ($isRusticBackup && isset($statusData['repository_size'])) {
                $server->update(['repository_backup_bytes' => $statusData['repository_size']]);

                Log::info('Backup record created successfully (rustic)', [
                    'backup_id' => $backup->id,
                    'backup_uuid' => $backup->uuid,
                    'disk' => $backup->disk,
                    'repository_size_mb' => round($statusData['repository_size'] / 1024 / 1024, 2),
                ]);
            } else {
                Log::info('Backup record created successfully', [
                    'backup_id' => $backup->id,
                    'backup_uuid' => $backup->uuid,
                    'disk' => $backup->disk,
                    'size_mb' => round($backup->bytes / 1024 / 1024, 2),
                ]);
            }

            if ($backup->is_automatic) {
                // A server with an explicit per-server limit rotates against the
                // *total* backup count (deleting the oldest unlocked backups,
                // automatic or manual). Otherwise fall back to the global,
                // automatic-only safety cap.
                if ($server->hasBackupCountLimit()) {
                    $this->pruneBackupsForServerLimit($server, $backup, $job->uuid);
                } else {
                    $this->pruneOldAutomaticBackups($server, $backup, $job->uuid);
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

                // If this was a rustic backup and we got the updated repository size, update the server
                if ($isRusticBackup && isset($statusData['repository_size'])) {
                    $server->update(['repository_backup_bytes' => $statusData['repository_size']]);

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

            $backup->delete();
            ++$deletedCount;
        }

        // If the daemon reported the updated repository size, reflect it on the server.
        if (isset($statusData['repository_size'])) {
            $server->update(['repository_backup_bytes' => $statusData['repository_size']]);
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

    private function handleDownloadCompletion(ElytraJob $job, array $statusData): void
    {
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

        if (!isset($statusData['repository_size'])) {
            Log::warning('Prune completed without repository_size', ['job_id' => $job->id]);

            return;
        }

        $server = $job->server;
        $server->update(['repository_backup_bytes' => $statusData['repository_size']]);

        Log::info('Repository pruned, updated size', [
            'server_uuid' => $server->uuid,
            'repository_size_mb' => round($statusData['repository_size'] / 1024 / 1024, 2),
        ]);
    }

    private function submitDeleteAllJob(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        $backups = $this->persistLegacyDeleteAllTargets($server, $job);

        $elytraJobData = [
            'server_id' => $server->uuid,
            'backups' => $backups,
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

            $job->setRawAttributes($locked->getAttributes(), true);

            return $jobData['backups'];
        });
    }

    private function snapshotDeleteAllTargets(Server $server): array
    {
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
            'backup_download' => 'download',
            'backup_delete_all' => 'delete_all',
            'backup_prune' => 'prune',
            default => 'unknown',
        };
    }

    private function generateBackupUuid(): string
    {
        return (string) \Illuminate\Support\Str::uuid();
    }

    private function generateBackupName(): string
    {
        return 'Backup at ' . now()->format('Y-m-d Hi');
    }

    private function mapElytraAdapterToModel(string $elytraAdapter): string
    {
        return match ($elytraAdapter) {
            'rustic_local' => Backup::ADAPTER_RUSTIC_LOCAL,
            'rustic_s3' => Backup::ADAPTER_RUSTIC_S3,
            default => Backup::ADAPTER_RUSTIC_LOCAL,
        };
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
    private function pruneBackupsForServerLimit(Server $server, Backup $justCreated, string $completionRequestId): void
    {
        if (!$server->hasBackupCountLimit()) {
            return;
        }

        $limit = $server->backup_limit;
        $successfulCount = $server->backups()->where('is_successful', true)->count();

        if ($successfulCount <= $limit) {
            return;
        }

        $excessCount = $successfulCount - $limit;

        $oldBackups = $server->backups()
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->where('id', '!=', $justCreated->id)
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
    private function pruneOldAutomaticBackups(Server $server, Backup $justCreated, string $completionRequestId): void
    {
        $limit = config('backups.automatic_backup_limit', 32);

        if ($limit <= 0) {
            return;
        }

        $unlockedAutomaticBackupCount = $server->backups()
            ->where('is_automatic', true)
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->count();

        if ($unlockedAutomaticBackupCount <= $limit) {
            return;
        }

        $excessCount = $unlockedAutomaticBackupCount - $limit;

        $oldBackups = $server->backups()
            ->where('is_automatic', true)
            ->where('is_successful', true)
            ->where('is_locked', false)
            ->where('id', '!=', $justCreated->id)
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

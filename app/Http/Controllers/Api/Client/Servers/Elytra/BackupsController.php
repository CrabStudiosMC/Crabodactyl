<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra;

use Illuminate\Http\Request;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Facades\Activity;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\Permission;
use Pterodactyl\Enums\Daemon\Adapters;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Illuminate\Auth\Access\AuthorizationException;
use Pterodactyl\Services\Backups\DownloadLinkService;
use Pterodactyl\Transformers\Api\Client\BackupTransformer;
use Pterodactyl\Exceptions\Service\Backup\BackupLockedException;
use Pterodactyl\Http\Controllers\Api\Client\ClientApiController;
use Pterodactyl\Services\Users\AccountIdentityConfirmationService;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Pterodactyl\Exceptions\Service\Backup\BackupOperationConflictException;
use Pterodactyl\Http\Requests\Api\Client\Servers\Backups\StoreBackupRequest;
use Pterodactyl\Http\Requests\Api\Client\Servers\Backups\RestoreBackupRequest;

class BackupsController extends ClientApiController
{
    public function __construct(
        private ElytraJobService $elytraJobService,
        private DownloadLinkService $downloadLinkService,
        private BackupTransformer $transformer,
        private AccountIdentityConfirmationService $identityConfirmationService,
    ) {
        parent::__construct();
    }

    public function index(Request $request, Server $server): array
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_READ, $server)) {
            throw new AuthorizationException();
        }

        $limit = min($request->query('per_page') ?? 20, 50);

        $backups = $server->backups()
            ->orderBy('created_at', 'desc')
            ->paginate($limit);

        $rusticBackupSum = $server->backups()
            ->where('is_successful', true)
            ->whereIn('disk', Adapters::all_elytra())
            ->sum('bytes');

        $rusticSumMb = round($rusticBackupSum / 1024 / 1024, 2);

        $repositoryUsageBytes = $server->calculatedRepositoryBackupBytes();
        $repositoryUsageMb = round($repositoryUsageBytes / 1024 / 1024, 2);
        $hasStorageLimit = $server->hasBackupStorageLimit();
        $storageLimitMb = $hasStorageLimit ? $server->backup_storage_limit : null;
        $storageLimitBytes = $server->getBackupStorageLimitBytes();
        $storageUsagePercentage = $storageLimitBytes !== null
            ? round(($repositoryUsageBytes / $storageLimitBytes) * 100, 1)
            : null;
        $storageAvailableMb = $storageLimitBytes !== null
            ? round(max(0, $storageLimitBytes - $repositoryUsageBytes) / 1024 / 1024, 2)
            : null;
        // Preserve the existing compatibility key while treating equality as
        // exhausted capacity: central admission rejects at-or-above the limit.
        $isAtOrOverStorageLimit = $storageLimitBytes !== null
            && $repositoryUsageBytes >= $storageLimitBytes;

        $repositoryStates = $server->backupRepositoryStates()->get();
        $repositoryAdapters = $server->backups()
            ->where('is_successful', true)
            ->whereIn('disk', Adapters::all_elytra())
            ->distinct()
            ->pluck('disk');
        $hasRepository = $repositoryUsageMb > 0 || $repositoryAdapters->isNotEmpty() || $repositoryStates->isNotEmpty();
        $needsPruning = $repositoryStates->contains(
            fn ($state) => $state->needsMaintenance()
        );
        // Existing repositories predate deletion-generation tracking. Keep them
        // out of automatic pruning, but surface the unknown state so operators
        // can establish a clean baseline with an intentional manual prune.
        $hasUnknownRepository = $hasRepository && (
            $repositoryStates->isEmpty()
            || $repositoryAdapters->diff($repositoryStates->pluck('adapter'))->isNotEmpty()
            || $repositoryStates->contains(
                fn ($state) => !$state->hasEstablishedBaseline() && !$state->needsMaintenance()
            )
        );
        $pruneState = $needsPruning ? 'recommended' : ($hasUnknownRepository ? 'unknown' : 'clean');

        $totalUsedMb = $repositoryUsageMb;

        return $this->fractal->collection($backups)
            ->transformWith($this->transformer)
            ->addMeta([
                'backup_count' => $server->backups()->count(),
                'storage' => [
                    'used_mb' => $totalUsedMb,
                    'repository_usage_mb' => $repositoryUsageMb,
                    'rustic_backup_sum_mb' => $rusticSumMb,
                    // Kept as nullable compatibility keys for older clients. A
                    // deduplicated repository has no defensible per-snapshot
                    // subtraction from which to derive reclaimable bytes.
                    'overhead_mb' => null,
                    'overhead_percent' => null,
                    'needs_pruning' => $needsPruning,
                    'prune_state' => $pruneState,
                    'follow_up_prune_due_at' => $repositoryStates
                        ->pluck('follow_up_prune_due_at')
                        ->filter()
                        ->min()?->toIso8601String(),
                    'has_repository' => $hasRepository,
                    'limit_mb' => $storageLimitMb,
                    'has_limit' => $hasStorageLimit,
                    'usage_percentage' => $storageUsagePercentage,
                    'available_mb' => $storageAvailableMb,
                    'is_over_limit' => $isAtOrOverStorageLimit,
                ],
                'limits' => [
                    'count_limit' => $server->hasBackupCountLimit() ? $server->backup_limit : null,
                    'has_count_limit' => $server->hasBackupCountLimit(),
                    'storage_limit_mb' => $storageLimitMb,
                    'has_storage_limit' => $hasStorageLimit,
                ],
            ])
            ->toArray();
    }

    public function store(StoreBackupRequest $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_CREATE, $server)) {
            throw new AuthorizationException();
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_create',
            [
                'operation' => 'create',
                'adapter' => $server->node->backupDisk ?: config('backups.default', Backup::ADAPTER_RUSTIC_LOCAL),
                'ignored' => $request->input('ignored', ''),
                'name' => $request->input('name'),
                'is_locked' => (bool) $request->input('is_locked', false),
            ],
            $request->user()
        );

        Activity::event('backup:create')
            ->subject($server)
            ->property(['backup_name' => $request->input('name'), 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse($result);
    }

    public function show(Request $request, Server $server, Backup $backup): array
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_READ, $server)) {
            throw new AuthorizationException();
        }

        return $this->fractal->item($backup)
            ->transformWith($this->transformer)
            ->toArray();
    }

    public function destroy(Request $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }
        if ($backup->is_locked) {
            throw new BackupLockedException();
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_delete',
            [
                'operation' => 'delete',
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => $backup->snapshot_id,
            ],
            $request->user()
        );

        Activity::event('backup:delete')
            ->subject($server)
            ->property(['backup_name' => $backup->name, 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse($result);
    }

    public function restore(RestoreBackupRequest $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_RESTORE, $server)) {
            throw new AuthorizationException();
        }

        $this->requireWebSessionIdentityConfirmation($request);

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_restore',
            [
                'operation' => 'restore',
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => $backup->snapshot_id,
                'truncate_directory' => $request->boolean('truncate_directory'),
            ],
            $request->user()
        );

        Activity::event('backup:restore')
            ->subject($server)
            ->property(['backup_name' => $backup->name, 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse($result);
    }

    public function download(Request $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DOWNLOAD, $server)) {
            throw new AuthorizationException();
        }

        if (!$backup->is_successful) {
            throw new \Exception('Cannot download an incomplete backup.');
        }

        $url = $this->downloadLinkService->handle($backup, $request->user());

        // Issuing a signed URL proves only that a download was requested. Elytra
        // streams the response directly to the browser, so the Panel has no
        // trustworthy completion signal to record here.
        Activity::event('backup:download')
            ->subject($server)
            ->property([
                'backup_name' => $backup->name,
                'download_requested' => true,
            ])
            ->log();

        return new JsonResponse([
            'object' => 'signed_url',
            'attributes' => ['url' => $url],
        ]);
    }

    public function downloadFiles(Request $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DOWNLOAD, $server)) {
            throw new AuthorizationException();
        }

        if (!$backup->is_successful) {
            throw new BadRequestHttpException('Cannot download an incomplete backup.');
        }

        if (!$backup->isRustic()) {
            throw new BadRequestHttpException('Only Rustic backups support file downloads.');
        }

        $browse = $request->isMethod('get');
        if ($browse) {
            $request->validate(['path' => 'nullable|string|max:2048']);
            $paths = [(string) $request->input('path')];
        } else {
            $paths = $request->validate([
                'paths' => 'required|array|list|min:1|max:100',
                'paths.*' => 'required|string|max:2048',
            ])['paths'];
        }

        try {
            $url = $this->downloadLinkService->handleFiles($backup, $request->user(), $paths, $browse);
        } catch (\InvalidArgumentException $exception) {
            throw new BadRequestHttpException($exception->getMessage(), $exception);
        }

        if (!$browse) {
            Activity::event('backup:download')
                ->subject($server)
                ->property([
                    'backup_name' => $backup->name,
                    'download_requested' => true,
                    'download_mode' => 'selection',
                ])
                ->log();
        }

        return new JsonResponse([
            'object' => 'signed_url',
            'attributes' => ['url' => $url],
        ]);
    }

    public function rename(Request $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }

        $request->validate([
            'name' => 'required|string|max:191',
        ]);

        $backup->update([
            'name' => $request->input('name'),
        ]);

        Activity::event('backup:rename')
            ->subject($server)
            ->property(['old_name' => $backup->getOriginal('name'), 'new_name' => $backup->name])
            ->log();

        $transformed = $this->fractal->item($backup)
            ->transformWith($this->transformer)
            ->toArray();

        return new JsonResponse($transformed);
    }

    public function toggleLock(Request $request, Server $server, Backup $backup): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }

        $backup = DB::transaction(function () use ($server, $backup): Backup {
            // Serialize lock changes with delete-all target capture. This keeps
            // a backup locked before capture out of the destructive request and
            // lets the submission-time lock recheck protect later changes.
            Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();
            $lockedBackup = Backup::query()->whereKey($backup->id)->lockForUpdate()->firstOrFail();
            if ($this->elytraJobService->backupHasActiveDeletion($server, $lockedBackup->uuid)) {
                throw new BackupOperationConflictException('This backup is already queued for deletion, so its lock can no longer be changed.');
            }
            $lockedBackup->update(['is_locked' => !$lockedBackup->is_locked]);

            return $lockedBackup->refresh();
        });

        Activity::event('backup:lock')
            ->subject($server)
            ->property(['backup_name' => $backup->name, 'locked' => $backup->is_locked])
            ->log();

        $transformed = $this->fractal->item($backup)
            ->transformWith($this->transformer)
            ->toArray();

        return new JsonResponse($transformed);
    }

    public function deleteAll(Request $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }

        // This operation permanently destroys the server's complete Rustic
        // repository, including data not represented by a current Panel row.
        // A UI prompt alone is not an authorization boundary, so web sessions
        // must prove the account password (and TOTP when enabled) server-side.
        $this->requireWebSessionIdentityConfirmation($request);

        $backupCount = $server->backups()->count();

        // An empty panel backup table does not prove that the backing repository
        // is empty. Older deployments could leave an orphaned Rustic repository
        // after the final row was removed, so keep this operation idempotent and
        // let Elytra purge the server's exact configured repository roots.
        if ($server->backups()->where('is_locked', true)->exists()) {
            throw new BackupLockedException();
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_delete_all',
            [
                'operation' => 'delete_all',
            ],
            $request->user()
        );

        Activity::event('backup:delete_all')
            ->subject($server)
            ->property(['backup_count' => $backupCount, 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse($result);
    }

    private function requireWebSessionIdentityConfirmation(Request $request): void
    {
        // An actual ApiKey is an explicit credential carrying scoped backup
        // permissions. Sanctum represents cookie-authenticated browser users
        // with a TransientToken, so checking only for a non-null token would
        // accidentally exempt every normal web session from confirmation.
        if ($request->user()->currentAccessToken() instanceof ApiKey) {
            return;
        }

        $this->identityConfirmationService->handle(
            $request->user(),
            $request->input('password'),
            $request->input('totp_code'),
        );
    }

    public function bulkDelete(Request $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }

        // Validate backup_uuids
        $backupUuids = $request->input('backup_uuids', []);
        if (empty($backupUuids) || !is_array($backupUuids)) {
            return new JsonResponse([
                'error' => 'No backups specified for deletion.',
            ], 400);
        }

        // Limit to reasonable number of backups at once
        if (count($backupUuids) > 50) {
            return new JsonResponse([
                'error' => 'Cannot delete more than 50 backups at once. Use Delete All for larger operations.',
            ], 400);
        }

        // Verify all backups belong to this server. Order matches the UI
        // (newest first) so the daemon processes them in the same sequence
        // the user sees on screen.
        $backups = $server->backups()
            ->whereIn('uuid', $backupUuids)
            ->orderBy('created_at', 'desc')
            ->get();
        if ($backups->count() !== count($backupUuids)) {
            return new JsonResponse([
                'error' => 'One or more backups not found or do not belong to this server.',
            ], 404);
        }

        // Locked backups are protected from bulk deletion. The UI already
        // hides their selection checkbox, but reject the request here too
        // so direct API callers can't bypass the guard.
        $lockedNames = $backups->where('is_locked', true)->pluck('name')->all();
        if (!empty($lockedNames)) {
            return new JsonResponse([
                'error' => 'Cannot delete locked backups: ' . implode(', ', $lockedNames),
            ], 422);
        }

        // Group the selected backups by their adapter (disk). Each adapter is a
        // separate rustic repository, so the daemon deletes one repo at a time.
        $grouped = [];
        foreach ($backups as $backup) {
            $grouped[$backup->disk][] = [
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => (string) $backup->snapshot_id,
            ];
        }

        // Shape into the cross-repo contract. A key only exists for an adapter
        // that had at least one selected backup, so every group is non-empty.
        $groups = [];
        foreach ($grouped as $adapterType => $items) {
            $groups[] = [
                'adapter_type' => $adapterType,
                'backups' => $items,
            ];
        }

        // Submit a single bulk-delete job carrying all adapter groups.
        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_bulk_delete',
            [
                'operation' => 'bulk_delete',
                'groups' => $groups,
            ],
            $request->user()
        );

        Activity::event('backup:bulk_delete')
            ->subject($server)
            ->property(['backup_count' => $backups->count(), 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse([
            'message' => 'Bulk delete job submitted successfully',
            'job_id' => $result['job_id'],
            'backup_count' => $backups->count(),
        ]);
    }

    public function prune(Request $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_DELETE, $server)) {
            throw new AuthorizationException();
        }

        $adapter = $request->input('adapter');
        if (!$adapter) {
            $adapter = $this->resolveRusticAdapter($server);
        }

        if (!in_array($adapter, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3], true)) {
            throw new BadRequestHttpException('Prune is only supported for rustic-backed repositories.');
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_prune',
            [
                'operation' => 'prune',
                'adapter' => $adapter,
            ],
            $request->user()
        );

        Activity::event('backup:prune')
            ->subject($server)
            ->property(['adapter' => $adapter, 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse([
            'job_id' => $result['job_id'],
            'adapter' => $adapter,
        ], JsonResponse::HTTP_ACCEPTED);
    }

    private function resolveRusticAdapter(Server $server): ?string
    {
        $maintenanceAdapters = $server->backupRepositoryStates()
            ->where(function ($query) {
                $query->whereColumn('prune_generation', '>', 'pruned_generation')
                    ->orWhereNotNull('follow_up_prune_due_at');
            })
            ->pluck('adapter')
            ->all();
        $nodeDisk = $server->node->backupDisk ?? null;
        if (in_array($nodeDisk, $maintenanceAdapters, true)) {
            return $nodeDisk;
        }
        if ($maintenanceAdapters !== []) {
            return $maintenanceAdapters[0];
        }

        $disks = $server->backups()
            ->whereIn('disk', [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3])
            ->pluck('disk')
            ->unique()
            ->values();

        if ($disks->count() === 1) {
            return $disks->first();
        }

        if (in_array($nodeDisk, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3], true)) {
            return $nodeDisk;
        }

        return $disks->first() ?? $server->backupRepositoryStates()->value('adapter');
    }

    public function runIntegrityCheck(Request $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_READ, $server)) {
            throw new AuthorizationException();
        }

        $mode = $request->input('mode', 'index');
        if (!in_array($mode, ['index', 'subset-5', 'full'], true)) {
            throw new BadRequestHttpException('Invalid integrity check mode.');
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_integrity',
            [
                'operation' => 'integrity',
                'mode' => $mode,
            ],
            $request->user()
        );

        Activity::event('backup:integrity-check')
            ->subject($server)
            ->property([
                'mode' => $mode,
                'job_id' => $result['job_id'],
                'status' => $result['status'],
            ])
            ->log();

        return new JsonResponse($result, JsonResponse::HTTP_ACCEPTED);
    }
}

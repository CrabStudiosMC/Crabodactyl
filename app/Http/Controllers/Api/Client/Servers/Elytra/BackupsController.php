<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra;

use Illuminate\Http\Request;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use PragmaRX\Google2FA\Google2FA;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\Crypt;
use Pterodactyl\Enums\Daemon\Adapters;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Illuminate\Auth\Access\AuthorizationException;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Services\Backups\DownloadLinkService;
use Pterodactyl\Transformers\Api\Client\BackupTransformer;
use Pterodactyl\Http\Controllers\Api\Client\ClientApiController;
use Pterodactyl\Exceptions\Service\Backup\TooManyBackupsException;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Pterodactyl\Http\Requests\Api\Client\Servers\Backups\StoreBackupRequest;
use Pterodactyl\Http\Requests\Api\Client\Servers\Backups\RestoreBackupRequest;

class BackupsController extends ClientApiController
{
    public function __construct(
        private ElytraJobService $elytraJobService,
        private DownloadLinkService $downloadLinkService,
        private BackupTransformer $transformer,
        private Google2FA $google2FA,
        private ElytraRepository $elytraRepository,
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

        $repositoryUsageMb = round($server->repository_backup_bytes / 1024 / 1024, 2);

        $overheadMb = max(0, $repositoryUsageMb - $rusticSumMb);

        $totalUsedMb = $repositoryUsageMb;

        return $this->fractal->collection($backups)
            ->transformWith($this->transformer)
            ->addMeta([
                'backup_count' => $server->backups()->count(),
                'storage' => [
                    'used_mb' => $totalUsedMb,
                    'repository_usage_mb' => $repositoryUsageMb,
                    'rustic_backup_sum_mb' => $rusticSumMb,
                    'overhead_mb' => $overheadMb,
                    'overhead_percent' => $rusticSumMb > 0 ? round(($overheadMb / $rusticSumMb) * 100, 1) : 0,
                    'needs_pruning' => $overheadMb > $rusticSumMb * 0.1,
                    'limit_mb' => null,
                    'has_limit' => false,
                    'usage_percentage' => null,
                    'available_mb' => null,
                    'is_over_limit' => false,
                ],
                'limits' => [
                    'count_limit' => $server->hasBackupCountLimit() ? $server->backup_limit : null,
                    'has_count_limit' => $server->hasBackupCountLimit(),
                    'storage_limit_mb' => $server->hasBackupStorageLimit() ? $server->backup_storage_limit : null,
                    'has_storage_limit' => $server->hasBackupStorageLimit(),
                ],
            ])
            ->toArray();
    }

    public function store(StoreBackupRequest $request, Server $server): JsonResponse
    {
        if (!$request->user()->can(Permission::ACTION_BACKUP_CREATE, $server)) {
            throw new AuthorizationException();
        }

        // Backups can be disabled entirely for a server by setting the limit to 0.
        if (!$server->allowsBackups()) {
            throw new TooManyBackupsException(0, 'Backups are disabled for this server.');
        }

        // Manual backups are never auto-rotated (only scheduled/automatic backups
        // delete the oldest unlocked backup to make room). Reject the request when
        // the server is already at its backup limit so the user must free space by
        // unlocking or deleting a backup first.
        if ($server->hasBackupCountLimit() && $server->successfulBackupsCount() >= $server->backup_limit) {
            throw new TooManyBackupsException($server->backup_limit);
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            'backup_create',
            [
                'operation' => 'create',
                'adapter' => $request->input('adapter', $server->node->backupDisk),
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

        // Only require password/2FA for web session requests, not API keys
        if (!$request->user()->currentAccessToken()) {
            // Require password confirmation for this destructive operation
            $password = $request->input('password');
            if (empty($password) || !password_verify($password, $request->user()->password)) {
                throw new BadRequestHttpException('The password provided was not valid.');
            }

            // If user has 2FA enabled, require TOTP code
            if ($request->user()->use_totp) {
                $totpCode = $request->input('totp_code');
                if (empty($totpCode)) {
                    throw new BadRequestHttpException('Two-factor authentication code is required.');
                }

                $secret = Crypt::decrypt($request->user()->totp_secret);
                if (!$this->google2FA->verifyKey($secret, $totpCode)) {
                    throw new BadRequestHttpException('The two-factor authentication code provided was not valid.');
                }
            }
        }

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

        $backup->update([
            'is_locked' => !$backup->is_locked,
        ]);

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

        $backupCount = $server->backups()->count();

        if ($backupCount === 0) {
            return new JsonResponse([
                'error' => 'No backups to delete.',
            ], 400);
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

    /**
     * Ask the daemon to run a rustic integrity check against this server's
     * repositories now. Returns the daemon's immediate result; the daemon
     * will also have asynchronously POSTed the same result to the panel's
     * remote callback so the persisted status reflects the new state.
     */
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
        $disks = $server->backups()
            ->whereIn('disk', [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3])
            ->pluck('disk')
            ->unique()
            ->values();

        if ($disks->count() === 1) {
            return $disks->first();
        }

        $nodeDisk = $server->node->backupDisk ?? null;
        if (in_array($nodeDisk, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3], true)) {
            return $nodeDisk;
        }

        return $disks->first();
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

        $response = $this->elytraRepository
            ->setServer($server)
            ->triggerIntegrityCheck($mode);

        $payload = json_decode($response->getBody()->getContents(), true) ?: [];

        Activity::event('backup:integrity-check')
            ->subject($server)
            ->property('mode', $mode)
            ->property('status', $payload['status'] ?? 'unknown')
            ->log();

        return new JsonResponse($payload);
    }
}

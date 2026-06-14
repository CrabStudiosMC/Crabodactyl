<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Backups;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Backup;
use Pterodactyl\Services\Nodes\NodeJWTService;

class DownloadLinkService
{
    /**
     * DownloadLinkService constructor.
     */
    public function __construct(private NodeJWTService $jwtService)
    {
    }

    /**
     * Returns the URL that allows for a backup to be downloaded by an individual
     * user, or by the Wings control software.
     */
    public function handle(Backup $backup, User $user): string
    {
        // Validate backup can be downloaded
        $this->validateBackupForDownload($backup);

        // Rustic backups (local & S3) use JWT tokens. The daemon handles rustic
        // downloads internally by calling back to get the rustic config.
        $token = $this->jwtService
            ->setExpiresAt(CarbonImmutable::now()->addMinutes(15))
            ->setUser($user)
            ->setClaims([
                'backup_uuid' => $backup->uuid,
                'server_uuid' => $backup->server->uuid,
                'backup_disk' => $backup->disk,
                'repository_type' => $backup->getRepositoryType(),
                'snapshot_id' => $backup->snapshot_id,
            ])
            ->setScope(NodeJWTService::SCOPE_BACKUP_DOWNLOAD)
            ->handle($backup->server->node, $user->id . $backup->server->uuid);

        return sprintf('%s/download/backup?token=%s', $backup->server->node->getConnectionAddress(), $token->toString());
    }

    /**
     * Validates that a backup can be downloaded.
     */
    protected function validateBackupForDownload(Backup $backup): void
    {
        // General backup validation
        if (!$backup->is_successful) {
            throw new \InvalidArgumentException('Cannot download a failed backup.');
        }

        if (is_null($backup->completed_at)) {
            throw new \InvalidArgumentException('Cannot download backup that is still in progress.');
        }

        // Rustic-specific validation
        if ($backup->isRustic()) {
            if (!$backup->hasSnapshotId()) {
                throw new \InvalidArgumentException('Rustic backup cannot be downloaded: missing snapshot ID.');
            }

            // Validate snapshot ID format
            if (strlen($backup->snapshot_id) !== 64 && strlen($backup->snapshot_id) !== 8) {
                throw new \InvalidArgumentException('Rustic backup has invalid snapshot ID format.');
            }
        }
    }
}

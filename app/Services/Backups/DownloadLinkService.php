<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Backups;

use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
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

        return $this->buildSignedUrl($backup, $user, '/download/backup', NodeJWTService::SCOPE_BACKUP_DOWNLOAD);
    }

    /**
     * Returns a URL for Elytra's experimental, direct Rustic archive stream.
     *
     * This is deliberately separate from handle() so the established staged
     * download path remains the default and the two daemon endpoints cannot
     * accept each other's signed URLs.
     */
    public function handleStream(Backup $backup, User $user): string
    {
        $this->validateBackupForDownload($backup);

        if (!$backup->isRustic()) {
            throw new \InvalidArgumentException('Only Rustic backups can be streamed.');
        }

        return $this->buildSignedUrl(
            $backup,
            $user,
            '/download/backup/stream',
            NodeJWTService::SCOPE_BACKUP_DOWNLOAD_STREAM
        );
    }

    private function buildSignedUrl(Backup $backup, User $user, string $path, string $scope): string
    {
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
            ->setScope($scope)
            ->handle($backup->server->node, $user->id . $backup->server->uuid);

        // Signed URLs are returned to the browser, so they must use the
        // externally reachable node address rather than the optional internal
        // address used for Panel-to-daemon traffic.
        return sprintf('%s%s?token=%s', $backup->server->node->getBrowserConnectionAddress(), $path, $token->toString());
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

            // Existing installations can contain either a Rustic hash (or its
            // conventional short prefix) or the canonical Panel backup UUID
            // that was historically stored in snapshot_id. Elytra resolves the
            // latter through the immutable backup_uuid snapshot tag.
            $snapshotId = (string) $backup->snapshot_id;
            $isRusticHash = preg_match('/^(?:[a-f0-9]{8}|[a-f0-9]{64})$/D', $snapshotId) === 1;
            $isCanonicalUuid = Str::isUuid($snapshotId) && Str::lower($snapshotId) === $snapshotId;

            if (!$isRusticHash && !$isCanonicalUuid) {
                throw new \InvalidArgumentException('Rustic backup has invalid snapshot ID format.');
            }
        }
    }
}

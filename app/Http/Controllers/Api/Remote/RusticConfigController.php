<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Remote;

use Illuminate\Http\Request;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Models\Daemons\Elytra;
use Pterodactyl\Services\Backups\S3BackupSettings;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;

class RusticConfigController extends Controller
{
    /**
     * Get rustic configuration for a server.
     * This endpoint is called by Elytra to get the rustic backup configuration.
     */
    public function show(Request $request, string $uuid): JsonResponse
    {
        $server = Server::where('uuid', $uuid)->firstOrFail();

        // Ensure the requesting node actually owns this server. Without this check any node
        // holding a valid daemon token could read the deterministic rustic repository password
        // (and the global S3 credentials) for every server on the panel, regardless of which
        // node it lives on — breaking the per-server backup-encryption boundary cross-node.
        // (same class as GHSA-g7vw-f8p5-c728)
        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');
        if ($server->node_id !== $node->id) {
            throw new HttpForbiddenException('You do not have permission to access this server.');
        }

        $type = $request->query('type', 'local');

        if (!in_array($type, ['local', 's3'])) {
            return response()->json(['error' => 'Invalid backup type'], 400);
        }

        // Only advertise a rustic repo for this server if the server's node is
        // currently configured for this adapter, still owns backups created
        // with it, or has durable maintenance/accounting state for the repository.
        // The latter keeps the final old-adapter repository reachable after its
        // last snapshot row is removed but before both prune passes complete.
        // The daemon's integrity check opens every repo with a non-empty
        // RepositoryPath, so returning an empty payload here is what stops it
        // from checking adapters this server doesn't actually use.
        if (!$this->serverUsesRusticAdapter($server, $type, $request->boolean('scheduled_integrity'))) {
            return response()->json([
                'backup_type' => $type,
                'repository_password' => '',
                'repository_path' => '',
            ]);
        }

        $s3 = $type === 's3' ? app(S3BackupSettings::class)->configuration() : [];
        if ($type === 's3' && !S3BackupSettings::configured($s3)) {
            return response()->json(['error' => 'Configure shared S3 storage in Admin Settings → Backups first.'], 400);
        }

        $config = [
            'backup_type' => $type,
            'repository_password' => $this->getRepositoryPassword($server),
            'repository_path' => $this->getRepositoryPath(
                $server, $type, $s3, $request->query('local_layout') === 'elytra'
            ),
        ];

        if ($type === 's3') {
            $config['s3_credentials'] = $this->getS3Credentials($s3);
        }

        return response()->json($config);
    }

    /**
     * Determine whether the server actually uses the rustic adapter of the
     * given short type ('local' | 's3'), either because its node is set to
     * that adapter, owns at least one backup created with it, or still has a
     * durable repository state which requires maintenance/accounting access.
     */
    private function serverUsesRusticAdapter(Server $server, string $type, bool $scheduledIntegrity): bool
    {
        $disk = $type === 'local' ? Backup::ADAPTER_RUSTIC_LOCAL : Backup::ADAPTER_RUSTIC_S3;

        // A configured disk can be empty before the first backup or after the last deletion.
        if ($scheduledIntegrity) {
            return $server->backups()->where('disk', $disk)->successful()->exists();
        }

        if (($server->node->backupDisk ?? null) === $disk) {
            return true;
        }

        return $server->backups()->where('disk', $disk)->exists()
            || $server->backupRepositoryStates()->where('adapter', $disk)->exists();
    }

    /**
     * Generate server-specific repository password.
     * This password is derived from the server UUID and application key for consistency.
     */
    private function getRepositoryPassword(Server $server): string
    {
        // Use a deterministic approach: hash server UUID with app key
        // This ensures the same password is generated each time for the same server
        return hash('sha256', $server->uuid . config('app.key'));
    }

    /**
     * Get server-specific repository path.
     */
    private function getRepositoryPath(Server $server, string $type, array $s3Config, bool $elytraLayout = true): string
    {
        if ($type === 'local') {
            $local = config('backups.disks.rustic_local');
            $basePath = $local['repository_base_path'] ?? Elytra::REPOSITORY_ROOT;
            // Older nodes cannot translate the new default. Preserve explicit operator overrides.
            if (!$elytraLayout && empty($local['repository_base_explicit']) && $basePath === Elytra::REPOSITORY_ROOT) {
                $basePath = Elytra::LEGACY_REPOSITORY_ROOT;
            }

            return rtrim($basePath, '/') . '/' . $server->uuid;
        }

        // For S3, return the actual S3 path that rustic will use
        $bucket = $s3Config['bucket'] ?? '';
        $prefix = rtrim($s3Config['prefix'] ?? 'rustic-repos/', '/');

        return $bucket . '/' . ($prefix !== '' ? $prefix . '/' : '') . $server->uuid;
    }

    private function getS3Credentials(array $config): array
    {
        return [
            'access_key_id' => $config['key'] ?? '',
            'secret_access_key' => $config['secret'] ?? '',
            'session_token' => $config['session_token'] ?? '',
            'region' => $config['region'] ?? 'us-east-1',
            'bucket' => $config['bucket'],
            'endpoint' => $config['endpoint'] ?? '',
            'read_endpoint' => $config['read_endpoint'] ?? '',
            'force_path_style' => $config['force_path_style'] ?? false,
            'disable_ssl' => $config['disable_ssl'] ?? false,
            'ca_cert_path' => $config['ca_cert_path'] ?? '',
        ];
    }
}

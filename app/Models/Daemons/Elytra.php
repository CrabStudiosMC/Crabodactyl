<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Models\Daemons;

use Illuminate\Support\Str;
use Pterodactyl\Models\Node;
use Illuminate\Container\Container;
use Pterodactyl\Contracts\Daemon\Daemon;
use Illuminate\Contracts\Encryption\Encrypter;

class Elytra implements Daemon
{
    public const REPOSITORY_ROOT = '/var/lib/elytra/rustic-repos';
    public const LEGACY_REPOSITORY_ROOT = '/var/lib/pterodactyl/rustic-repos';

    public function getConfiguration(Node $node): array
    {
        return [
            'debug' => false,
            'uuid' => $node->uuid,
            'token_id' => $node->daemon_token_id,
            'token' => Container::getInstance()->make(Encrypter::class)->decrypt($node->daemon_token),
            'api' => [
                'host' => '0.0.0.0',
                'port' => $node->daemonListen,
                'ssl' => [
                    'enabled' => (!$node->behind_proxy && $node->scheme === 'https'),
                    'cert' => '/etc/letsencrypt/live/' . Str::lower($node->getInternalFqdn()) . '/fullchain.pem',
                    'key' => '/etc/letsencrypt/live/' . Str::lower($node->getInternalFqdn()) . '/privkey.pem',
                ],
                'upload_limit' => $node->upload_size,
            ],
            'system' => [
                'data' => $node->daemonBase,
                'sftp' => [
                    'bind_port' => $node->daemonSFTP,
                ],
                'backups' => [
                    'rustic' => $this->getBackupConfiguration(),
                ],
            ],
            'allowed_mounts' => $node->mounts->pluck('source')->toArray(),
            'remote' => route('index'),
            'allowed_origins' => array_values(array_unique(array_filter([
                config('app.url'),
                ...config('cors.allowed_origins', []),
            ]))),
        ];
    }

    private function getBackupConfiguration()
    {
        $localConfig = config('backups.disks.rustic_local', []);
        $runtime = [
            'binary_path' => $localConfig['binary_path'] ?? 'rustic',
            'prune_timeout' => $localConfig['prune_timeout'] ?? 6 * 60 * 60,
            'prune_cleanup_timeout' => $localConfig['prune_cleanup_timeout'] ?? 60 * 60,
            'delete_all_timeout' => $localConfig['delete_all_timeout'] ?? 24 * 60 * 60,
            'integrity_check_timeout' => $localConfig['integrity_check_timeout'] ?? 24 * 60 * 60,
        ];

        // Elytra checks destructive operations against its local mount root.
        $path = $localConfig['repository_base_path'] ?? null;
        if ($path && ($path !== self::REPOSITORY_ROOT || !empty($localConfig['repository_base_explicit']))) {
            $runtime['local'] = ['repository_path' => $path];
        }

        return $runtime;
    }

    public function getAutoDeploy(Node $node, string $token): string
    {
        $debugFlag = config('app.debug') ? ' --allow-insecure' : '';

        return 'cd /etc/elytra && sudo elytra configure --panel-url ' . escapeshellarg(config('app.url')) . ' --token ' . escapeshellarg($token) . ' --node ' . escapeshellarg((string) $node->id) . $debugFlag . '';
    }
}

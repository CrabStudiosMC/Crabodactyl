<?php

namespace Pterodactyl\Services\Backups;

use Pterodactyl\Models\Node;
use Pterodactyl\Models\Backup;
use Illuminate\Support\Facades\Crypt;
use Pterodactyl\Models\BackupRepositoryState;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Contracts\Repository\SettingsRepositoryInterface;

class S3BackupSettings
{
    private const KEY = 'settings::backups:s3';

    public function __construct(private SettingsRepositoryInterface $settings) {}

    public function managed(): bool
    {
        $config = config('backups.disks.rustic_s3');

        return config('pterodactyl.load_environment_only') || config('backups.s3_environment')
            || filled($config['bucket'] ?? null) || filled($config['key'] ?? null) || filled($config['secret'] ?? null);
    }

    public function configuration(): array
    {
        $config = config('backups.disks.rustic_s3');
        if ($this->managed()) {
            return $config;
        }

        $saved = $this->settings->get(self::KEY, null);

        return $saved ? json_decode(Crypt::decryptString($saved), true, flags: JSON_THROW_ON_ERROR) : $config;
    }

    public function ready(): bool
    {
        return self::configured($this->configuration());
    }

    public static function configured(array $config): bool
    {
        return filled($config['bucket'] ?? null) && filled($config['key'] ?? null) && filled($config['secret'] ?? null);
    }

    public function validateDisk(?string $disk): void
    {
        if ($disk === Backup::ADAPTER_RUSTIC_S3 && !$this->ready()) {
            throw ValidationException::withMessages(['backupDisk' => 'Configure shared S3 storage in Admin Settings → Backups first.']);
        }
    }

    public function inUse(): bool
    {
        return Node::where('backupDisk', Backup::ADAPTER_RUSTIC_S3)->exists()
            || Backup::where('disk', Backup::ADAPTER_RUSTIC_S3)->exists()
            || BackupRepositoryState::where('adapter', Backup::ADAPTER_RUSTIC_S3)->exists();
    }

    public function save(array $data): void
    {
        abort_if($this->managed(), 403);
        $current = $this->configuration();
        $destination = [
            'bucket' => $data['bucket'],
            'prefix' => trim($data['prefix'] ?? '', '/'),
            'endpoint' => rtrim($data['endpoint'] ?? '', '/'),
        ];
        $ready = self::configured($current);
        $changed = array_diff_assoc($destination, $current);
        if ($changed && $ready && $this->inUse()) {
            throw ValidationException::withMessages(['bucket' => 'The S3 destination cannot change while nodes or existing repositories use it.']);
        }

        if ($changed || !$ready || filled($data['access_key_id'] ?? null) || filled($data['secret'] ?? null)) {
            if (blank($data['access_key_id'] ?? null) || blank($data['secret'] ?? null)) {
                throw ValidationException::withMessages(['secret' => 'Enter both the access key ID and secret access key.']);
            }
        }

        $config = $destination + [
            'region' => $data['region'],
            'force_path_style' => (bool) ($data['force_path_style'] ?? false),
            'key' => $data['access_key_id'] ?? $current['key'],
            'secret' => $data['secret'] ?? $current['secret'],
        ];
        $this->settings->set(self::KEY, Crypt::encryptString(json_encode($config, JSON_THROW_ON_ERROR)));
    }
}

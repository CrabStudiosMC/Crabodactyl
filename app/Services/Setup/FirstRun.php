<?php

namespace Pterodactyl\Services\Setup;

use Illuminate\Support\Str;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Setting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

class FirstRun
{
    public const CLAIM = 'setup:claim';

    public static function pending(): bool
    {
        return PanelDatabase::pending()
            || (!User::exists() && Setting::where('key', self::CLAIM)->value('value') !== 'complete');
    }

    // Serialise key rotation and database selection before a database is available.
    public static function locked(callable $callback): mixed
    {
        $directory = base_path('var/setup');
        File::ensureDirectoryExists($directory, 0700);
        $lock = fopen($directory, 'r');
        try {
            if (!flock($lock, LOCK_EX)) {
                throw new \RuntimeException('Could not lock the setup directory.');
            }
            PanelDatabase::restore();

            return $callback();
        } finally {
            fclose($lock);
        }
    }

    public static function issueKey(): ?string
    {
        if (PanelDatabase::pending()) {
            return self::locked(function () {
                if (!PanelDatabase::pending()) {
                    return self::issueKey();
                }

                $key = Str::random(24);
                // The CLI and web server may run as different users inside the private directory.
                File::replace(base_path('var/setup/claim'), self::claim($key), 0644);

                return $key;
            });
        }

        return DB::transaction(function () {
            // An existing panel must never be claimed through the browser.
            if (!self::pending()) {
                return null;
            }

            $key = Str::random(24);
            Setting::firstOrCreate(['key' => self::CLAIM], ['value' => '']);
            $claim = Setting::where('key', self::CLAIM)->lockForUpdate()->firstOrFail();
            if ($claim->value === 'complete' || User::exists()) {
                return null;
            }

            $claim->update(['value' => self::claim($key)]);

            return $key;
        });
    }

    public static function authorised(string $digest, bool $consume = false): bool
    {
        if (PanelDatabase::pending()) {
            $path = base_path('var/setup/claim');

            return !$consume && is_file($path) && self::valid(File::get($path), $digest);
        }

        $query = Setting::where('key', self::CLAIM);
        // Hold this lock through account creation, so two verified browsers cannot both finish.
        $claim = ($consume ? $query->lockForUpdate() : $query)->first();
        if (!$claim || User::exists()) {
            return false;
        }

        if (!self::valid($claim->value, $digest)) {
            return false;
        }

        if ($consume) {
            $claim->update(['value' => 'complete']);
        }

        return true;
    }

    private static function claim(string $key): string
    {
        return now()->addMinutes(30)->timestamp . ':' . hash('sha256', $key);
    }

    private static function valid(string $value, string $digest): bool
    {
        [$expires, $hash] = array_pad(explode(':', $value, 2), 2, '');

        return (int) $expires > time() && $digest !== '' && hash_equals($hash, $digest);
    }
}

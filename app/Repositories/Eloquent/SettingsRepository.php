<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Repositories\Eloquent;

use Pterodactyl\Models\Setting;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Contracts\Repository\SettingsRepositoryInterface;

class SettingsRepository extends EloquentRepository implements SettingsRepositoryInterface
{
    public const CACHE_KEY = 'pterodactyl:settings:v1';

    private static array $cache = [];

    private static array $databaseMiss = [];

    /**
     * Return the model backing this repository.
     */
    public function model(): string
    {
        return Setting::class;
    }

    /**
     * Store a new persistent setting in the database.
     *
     * @throws \Pterodactyl\Exceptions\Model\DataValidationException
     */
    public function set(string $key, ?string $value = null)
    {
        $this->withoutFreshModel()->updateOrCreate(['key' => $key], ['value' => $value ?? '']);

        Cache::forget(self::CACHE_KEY);
        $this->clearCache($key);
        self::$cache[$key] = $value;
    }

    /**
     * Return all settings using a shared snapshot and seed the request-local
     * item cache so subsequent lookups do not query the database again.
     */
    public function all(): Collection
    {
        $settings = Cache::rememberForever(self::CACHE_KEY, fn () => parent::all());

        foreach ($settings as $setting) {
            self::$cache[$setting->key] = $setting->value;
        }

        return $settings;
    }

    /**
     * Retrieve a persistent setting from the database.
     */
    public function get(string $key, mixed $default = null): mixed
    {
        if (config('database.default') === 'setup') {
            return value($default);
        }

        // If item has already been requested return it from the cache. If
        // we already know it is missing, immediately return the default value.
        if (array_key_exists($key, self::$cache)) {
            return self::$cache[$key];
        } elseif (array_key_exists($key, self::$databaseMiss)) {
            return value($default);
        }

        $instance = $this->getBuilder()->where('key', $key)->first();
        if (is_null($instance)) {
            self::$databaseMiss[$key] = true;

            return value($default);
        }

        return self::$cache[$key] = $instance->value;
    }

    /**
     * Remove a key from the database cache.
     */
    public function forget(string $key)
    {
        $this->deleteWhere(['key' => $key]);
        Cache::forget(self::CACHE_KEY);
        $this->clearCache($key);
    }

    /**
     * Remove a key from the cache.
     */
    private function clearCache(string $key)
    {
        unset(self::$cache[$key], self::$databaseMiss[$key]);
    }
}

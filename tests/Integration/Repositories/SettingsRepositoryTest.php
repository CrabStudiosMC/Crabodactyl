<?php

namespace Pterodactyl\Tests\Integration\Repositories;

use Pterodactyl\Models\Setting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Repositories\Eloquent\SettingsRepository;

class SettingsRepositoryTest extends IntegrationTestCase
{
    public function setUp(): void
    {
        parent::setUp();

        Cache::forget(SettingsRepository::CACHE_KEY);
    }

    public function tearDown(): void
    {
        Cache::forget(SettingsRepository::CACHE_KEY);

        parent::tearDown();
    }

    public function testAllCachesTheSnapshotAndSeedsIndividualLookups(): void
    {
        $key = 'settings::tests:cached';
        Setting::query()->updateOrCreate(['key' => $key], ['value' => 'original']);

        $repository = app(SettingsRepository::class);
        $settings = $repository->all();

        $connection = DB::connection();
        $connection->flushQueryLog();
        $connection->enableQueryLog();

        try {
            $cachedSettings = app(SettingsRepository::class)->all();
            $cachedValue = app(SettingsRepository::class)->get($key, 'fallback');
            $queryCount = count($connection->getQueryLog());
        } finally {
            $connection->disableQueryLog();
        }

        $this->assertSame('original', $settings->firstWhere('key', $key)->value);
        $this->assertSame('original', $cachedSettings->firstWhere('key', $key)->value);
        $this->assertSame('original', $cachedValue);
        $this->assertSame(0, $queryCount);
    }

    public function testSetAndForgetInvalidateTheSharedSnapshot(): void
    {
        $key = 'settings::tests:invalidation';
        Setting::query()->updateOrCreate(['key' => $key], ['value' => 'original']);

        $repository = app(SettingsRepository::class);
        $repository->all();
        $repository->set($key, 'updated');

        $this->assertSame('updated', app(SettingsRepository::class)->all()->firstWhere('key', $key)->value);

        $repository->forget($key);

        $this->assertNull(app(SettingsRepository::class)->all()->firstWhere('key', $key));
    }
}

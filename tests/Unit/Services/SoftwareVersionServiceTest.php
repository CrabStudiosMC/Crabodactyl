<?php

namespace Pterodactyl\Tests\Unit\Services;

use Pterodactyl\Tests\TestCase;
use Illuminate\Support\Facades\Http;
use Pterodactyl\Services\Helpers\SoftwareVersionService;

class SoftwareVersionServiceTest extends TestCase
{
    public function testBetaOrderingAndCacheAreIndependentOfStableUpdates(): void
    {
        Http::preventStrayRequests();
        Http::fake([
            '*/Crabodactyl/releases?*' => Http::response([
                ['tag_name' => 'v4.7.0-beta.11', 'draft' => true, 'prerelease' => true],
                ['tag_name' => 'v4.7.0-beta.9', 'draft' => false, 'prerelease' => true],
                ['tag_name' => 'v4.7.0-beta.10', 'draft' => false, 'prerelease' => true],
                ['tag_name' => 'v4.6.2', 'draft' => false, 'prerelease' => false],
            ]),
            '*/Crabodactyl/releases/latest' => Http::response(['tag_name' => 'v4.6.2']),
        ]);

        $versions = app(SoftwareVersionService::class);
        config(['app.version' => 'v4.7.0-beta.9']);
        $update = $versions->panelUpdate();
        $this->assertSame('available', $update['status']);
        $this->assertSame('v4.7.0-beta.10', $update['latest']);

        config(['app.version' => 'v4.7.0-beta.10']);
        $this->assertSame('current', $versions->panelUpdate()['status']);
        config(['app.version' => 'v4.6.2']);
        $this->assertSame('current', $versions->panelUpdate()['status']);
        Http::assertSentCount(2);
    }

    public function testStableReleaseSupersedesItsBetas(): void
    {
        Http::fake(['*' => Http::response([
            ['tag_name' => 'v3.2.0-beta.5', 'draft' => false, 'prerelease' => true],
            ['tag_name' => 'v3.2.0', 'draft' => false, 'prerelease' => false],
        ])]);

        config(['app.version' => 'v3.2.0-beta.5']);
        $update = app(SoftwareVersionService::class)->panelUpdate();
        $this->assertSame('available', $update['status']);
        $this->assertSame('v3.2.0', $update['latest']);
    }
}

<?php

namespace Pterodactyl\Tests\Integration\Api\Remote;

use Carbon\CarbonImmutable;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class BackupIntegrityStatusControllerTest extends IntegrationTestCase
{
    public function testNewerFailureReplacesAnExistingUtcResultInAWesternTimeZone(): void
    {
        config(['app.timezone' => 'America/New_York']);
        [, $server] = $this->generateTestAccount();
        $previous = CarbonImmutable::now('UTC')->subDays(random_int(2, 30))->startOfSecond();
        $server->newQuery()->whereKey($server->id)->update([
            'backup_integrity_status' => 'ok',
            'backup_integrity_mode' => 'index',
            'backup_integrity_checked_at' => $previous->toDateTimeString(),
        ]);

        $failure = $previous->addHour()->setTimezone(config('app.timezone'));
        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'error',
                'mode' => 'index',
                'checked_at' => $failure->toIso8601String(),
                'error' => (string) \Illuminate\Support\Str::uuid(),
            ])->assertNoContent();

        $server->refresh();
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame($failure->utc()->toDateTimeString(), $server->getRawOriginal('backup_integrity_checked_at'));
        $this->assertSame($failure->toIso8601String(), $server->backup_integrity_checked_at->toIso8601String());
    }

    public function testDedicatedCallbackPreservesStrongerFailuresUntilAnEquivalentCheckPasses(): void
    {
        [, $server] = $this->generateTestAccount();
        $firstCheckedAt = CarbonImmutable::parse('2026-08-30T10:00:00Z');
        $server->forceFill([
            'backup_integrity_status' => 'error',
            'backup_integrity_mode' => 'full',
            'backup_integrity_checked_at' => $firstCheckedAt,
            'backup_integrity_error' => 'missing pack',
        ])->save();

        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'ok',
                'mode' => 'index',
                'checked_at' => '2026-08-30T11:00:00Z',
                'error' => null,
            ])
            ->assertNoContent();

        $server->refresh();
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame('full', $server->backup_integrity_mode);
        $this->assertTrue($server->backup_integrity_checked_at->equalTo($firstCheckedAt));
        $this->assertSame('missing pack', $server->backup_integrity_error);

        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'error',
                'mode' => 'index',
                'checked_at' => '2026-08-30T11:15:00Z',
                'error' => 'index also failed',
            ])
            ->assertNoContent();
        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'ok',
                'mode' => 'subset-5',
                'checked_at' => '2026-08-30T11:30:00Z',
                'error' => null,
            ])
            ->assertNoContent();

        $server->refresh();
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame('full', $server->backup_integrity_mode);
        $this->assertTrue($server->backup_integrity_checked_at->equalTo($firstCheckedAt));
        $this->assertSame('missing pack', $server->backup_integrity_error);

        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'ok',
                'mode' => 'full',
                'checked_at' => '2026-08-30T12:00:00Z',
                'error' => null,
            ])
            ->assertNoContent();

        $server->refresh();
        $this->assertSame('ok', $server->backup_integrity_status);
        $this->assertSame('full', $server->backup_integrity_mode);
        $this->assertTrue($server->backup_integrity_checked_at->equalTo(CarbonImmutable::parse('2026-08-30T12:00:00Z')));
        $this->assertNull($server->backup_integrity_error);

        // A newer failure is always operationally relevant when the current
        // state is healthy, even when it came from a cheaper check.
        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'error',
                'mode' => 'index',
                'checked_at' => '2026-08-30T13:00:00Z',
                'error' => 'index is inconsistent',
            ])
            ->assertNoContent();

        $server->refresh();
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame('index', $server->backup_integrity_mode);
        $this->assertSame('index is inconsistent', $server->backup_integrity_error);
    }

    public function testDedicatedCallbackRejectsUnknownModes(): void
    {
        [, $server] = $this->generateTestAccount();

        $this->asNode($server)
            ->postJson("/api/remote/servers/{$server->uuid}/backup-integrity", [
                'status' => 'ok',
                'mode' => 'subset-50',
                'checked_at' => CarbonImmutable::now()->toIso8601String(),
            ])
            ->assertUnprocessable();

        $this->assertNull($server->fresh()->backup_integrity_status);
    }

    private function asNode($server): self
    {
        $node = $server->node;

        return $this->withHeader('Authorization', 'Bearer ' . $node->daemon_token_id . '.' . decrypt($node->daemon_token));
    }
}

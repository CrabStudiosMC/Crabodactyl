<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\BackupRepositoryState;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class BackupStorageAccountingTest extends ClientApiIntegrationTestCase
{
    public function testHistoricalDeduplicatedRepositoryIsUnknownAndNeverReportedAsReclaimableSpace(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['repository_backup_bytes' => 500 * 1024 * 1024 * 1024]);
        Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'bytes' => 10 * 1024 * 1024,
            'is_successful' => true,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.repository_usage_mb', 512000)
            ->assertJsonPath('meta.storage.rustic_backup_sum_mb', 10)
            ->assertJsonPath('meta.storage.overhead_mb', null)
            ->assertJsonPath('meta.storage.overhead_percent', null)
            ->assertJsonPath('meta.storage.needs_pruning', false)
            ->assertJsonPath('meta.storage.prune_state', 'unknown')
            ->assertJsonPath('meta.storage.has_repository', true);
    }

    public function testTrackedRepositoryWithoutNewDeletionsIsReportedAsClean(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['repository_backup_bytes' => 1024]);
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 2,
            'pruned_generation' => 2,
            'last_pruned_at' => CarbonImmutable::now(),
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.needs_pruning', false)
            ->assertJsonPath('meta.storage.prune_state', 'clean')
            ->assertJsonPath('meta.storage.has_repository', true);
    }

    public function testNewlyTrackedRepositoryWithoutSuccessfulBaselineIsUnknown(): void
    {
        [$user, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'repository_bytes' => 1024,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.needs_pruning', false)
            ->assertJsonPath('meta.storage.prune_state', 'unknown');
    }

    public function testSuccessfulPrimaryPruneRemainsRecommendedUntilFollowUpCompletes(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $dueAt = CarbonImmutable::now()->addDay()->startOfSecond();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 2,
            'pruned_generation' => 2,
            'last_pruned_at' => CarbonImmutable::now(),
            'follow_up_prune_due_at' => $dueAt,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.needs_pruning', true)
            ->assertJsonPath('meta.storage.prune_state', 'recommended')
            ->assertJsonPath('meta.storage.follow_up_prune_due_at', $dueAt->toIso8601String());
    }

    public function testPerAdapterRepositoryBytesAreSummedWithoutLastWriterLoss(): void
    {
        [$user, $server] = $this->generateTestAccount();
        foreach ([
            Backup::ADAPTER_RUSTIC_LOCAL => 100 * 1024 * 1024,
            Backup::ADAPTER_RUSTIC_S3 => 200 * 1024 * 1024,
        ] as $adapter => $bytes) {
            Backup::factory()->create([
                'server_id' => $server->id,
                'disk' => $adapter,
                'is_successful' => true,
            ]);
            BackupRepositoryState::create([
                'server_id' => $server->id,
                'adapter' => $adapter,
                'repository_bytes' => $bytes,
                'last_pruned_at' => CarbonImmutable::now(),
            ]);
        }

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.repository_usage_mb', 300)
            ->assertJsonPath('meta.storage.used_mb', 300);
    }

    public function testStorageLimitMetadataUsesPhysicalRepositoryBytes(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update([
            'backup_storage_limit' => 400,
            'repository_backup_bytes' => 150 * 1024 * 1024,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.used_mb', 150)
            ->assertJsonPath('meta.storage.limit_mb', 400)
            ->assertJsonPath('meta.storage.has_limit', true)
            ->assertJsonPath('meta.storage.usage_percentage', 37.5)
            ->assertJsonPath('meta.storage.available_mb', 250)
            ->assertJsonPath('meta.storage.is_over_limit', false)
            ->assertJsonPath('meta.limits.storage_limit_mb', 400)
            ->assertJsonPath('meta.limits.has_storage_limit', true);
    }

    public function testStorageLimitMetadataTreatsExactLimitAsExhausted(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update([
            'backup_storage_limit' => 400,
            'repository_backup_bytes' => 400 * 1024 * 1024,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.usage_percentage', 100)
            ->assertJsonPath('meta.storage.available_mb', 0)
            ->assertJsonPath('meta.storage.is_over_limit', true);
    }

    public function testHistoricalScalarRemainsFallbackUntilEveryLiveAdapterHasReported(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['repository_backup_bytes' => 500 * 1024 * 1024]);
        foreach ([Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3] as $adapter) {
            Backup::factory()->create([
                'server_id' => $server->id,
                'disk' => $adapter,
                'is_successful' => true,
            ]);
        }
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'repository_bytes' => 100 * 1024 * 1024,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.repository_usage_mb', 500);

        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'repository_bytes' => 200 * 1024 * 1024,
        ]);
        $this->assertSame(300 * 1024 * 1024, $server->fresh()->calculatedRepositoryBackupBytes());
    }

    public function testRepositoryWithAnUnprunedDeletionIsReportedAsNeedingCleanup(): void
    {
        [$user, $server] = $this->generateTestAccount();

        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 1,
            'pruned_generation' => 0,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups'))
            ->assertOk()
            ->assertJsonPath('meta.storage.overhead_mb', null)
            ->assertJsonPath('meta.storage.needs_pruning', true)
            ->assertJsonPath('meta.storage.prune_state', 'recommended')
            ->assertJsonPath('meta.storage.has_repository', true);
    }

    public function testHistoricalUnknownRepositoryCanBeManuallyPruned(): void
    {
        [$user, $server] = $this->generateTestAccount();
        Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'is_successful' => true,
        ]);

        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->with(
                \Mockery::on(fn ($candidate) => $candidate->is($server)),
                'backup_prune',
                ['operation' => 'prune', 'adapter' => Backup::ADAPTER_RUSTIC_S3],
                \Mockery::on(fn ($actor) => $actor->is($user)),
            )
            ->andReturn(['job_id' => 'manual-baseline-prune']);

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/prune'))
            ->assertAccepted()
            ->assertJsonPath('job_id', 'manual-baseline-prune')
            ->assertJsonPath('adapter', Backup::ADAPTER_RUSTIC_S3);
    }
}

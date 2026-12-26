<?php

namespace Pterodactyl\Tests\Integration\Services\Elytra;

use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\BackupRepositoryState;
use Pterodactyl\Services\Elytra\Jobs\BackupJob;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Http\Controllers\Api\Remote\RusticConfigController;

class BackupPruneStateTest extends IntegrationTestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidCreateCompletionProvider')]
    public function testSuccessfulCreateFailsClosedBeforeWritingABackup(
        ?string $requestedAdapter,
        ?string $reportedAdapter,
        ?string $snapshotId,
    ): void {
        [$user, $server] = $this->generateTestAccount();
        $backupUuid = (string) Str::uuid();
        $jobData = [
            'operation' => 'create',
            'backup_uuid' => $backupUuid,
            'name' => 'invalid completion',
        ];
        if ($requestedAdapter !== null) {
            $jobData['adapter'] = $requestedAdapter;
        }
        $statusData = ['successful' => true];
        if ($reportedAdapter !== null) {
            $statusData['adapter'] = $reportedAdapter;
        }
        if ($snapshotId !== null) {
            $statusData['snapshot_id'] = $snapshotId;
        }

        try {
            app(BackupJob::class)->processStatusUpdate(
                $this->job($server->id, $user->id, 'backup_create', $jobData),
                $statusData,
            );
            $this->fail('An invalid successful backup completion was accepted.');
        } catch (\UnexpectedValueException) {
            $this->addToAssertionCount(1);
        }

        $this->assertDatabaseMissing('backups', ['uuid' => $backupUuid]);
        $this->assertDatabaseMissing('backup_repository_states', ['server_id' => $server->id]);
    }

    public static function invalidCreateCompletionProvider(): array
    {
        $canonicalSnapshot = str_repeat('a', 64);

        return [
            'missing requested adapter' => [null, Backup::ADAPTER_RUSTIC_LOCAL, $canonicalSnapshot],
            'missing reported adapter' => [Backup::ADAPTER_RUSTIC_LOCAL, null, $canonicalSnapshot],
            'mismatched adapter' => [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3, $canonicalSnapshot],
            'missing snapshot' => [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_LOCAL, null],
            'short snapshot prefix' => [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_LOCAL, str_repeat('a', 8)],
            'uppercase snapshot' => [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_LOCAL, str_repeat('A', 64)],
        ];
    }

    public function testSuccessfulCreatesTrackEachRepositoryAndSumPhysicalBytes(): void
    {
        [$user, $server] = $this->generateTestAccount();

        foreach ([
            Backup::ADAPTER_RUSTIC_LOCAL => 1000,
            Backup::ADAPTER_RUSTIC_S3 => 2000,
        ] as $adapter => $repositoryBytes) {
            $backupUuid = (string) Str::uuid();
            $job = $this->job($server->id, $user->id, 'backup_create', [
                'operation' => 'create',
                'backup_uuid' => $backupUuid,
                'adapter' => $adapter,
                'name' => "{$adapter} backup",
            ]);

            app(BackupJob::class)->processStatusUpdate($job, [
                'successful' => true,
                'adapter' => $adapter,
                'snapshot_id' => str_repeat($adapter === Backup::ADAPTER_RUSTIC_LOCAL ? 'a' : 'b', 64),
                'repository_size' => $repositoryBytes,
            ]);

            $state = BackupRepositoryState::query()->where([
                'server_id' => $server->id,
                'adapter' => $adapter,
            ])->firstOrFail();
            $this->assertSame($repositoryBytes, $state->repository_bytes);
            $this->assertFalse($state->hasEstablishedBaseline());
            $this->assertFalse($state->needsMaintenance());
        }

        $this->assertSame(3000, $server->fresh()->repository_backup_bytes);
    }

    public function testSuccessfulRusticDeleteMarksOnlyItsRepositoryForPruning(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_delete', [
            'operation' => 'delete',
            'backup_uuid' => $backup->uuid,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, [
            'successful' => true,
            'repository_size' => 1234,
        ]);

        $this->assertSoftDeleted('backups', ['id' => $backup->id]);
        $state = BackupRepositoryState::query()->where([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ])->firstOrFail();
        $this->assertSame(1, $state->prune_generation);
        $this->assertSame(0, $state->pruned_generation);
        $this->assertSame(1234, $state->repository_bytes);
        $this->assertSame(1234, $server->fresh()->repository_backup_bytes);
        $this->assertDatabaseMissing('backup_repository_states', [
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
        ]);
    }

    public function testBulkDeleteMarksEachAffectedRepositoryOnce(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $local = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_LOCAL,
            'snapshot_id' => 'local-snapshot',
        ]);
        $s3 = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => 's3-snapshot',
        ]);
        $job = $this->job($server->id, $user->id, 'backup_bulk_delete', [
            'operation' => 'bulk_delete',
            'groups' => [
                [
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [['backup_uuid' => $local->uuid, 'snapshot_id' => 'local-snapshot']],
                ],
                [
                    'adapter_type' => Backup::ADAPTER_RUSTIC_S3,
                    'backups' => [['backup_uuid' => $s3->uuid, 'snapshot_id' => 's3-snapshot']],
                ],
            ],
        ]);

        app(BackupJob::class)->processStatusUpdate($job, [
            'successful' => true,
            'backups' => [
                ['backup_uuid' => $local->uuid, 'successful' => true],
                ['backup_uuid' => $s3->uuid, 'successful' => true],
            ],
            'repository_sizes' => [
                Backup::ADAPTER_RUSTIC_LOCAL => 1000,
                Backup::ADAPTER_RUSTIC_S3 => 2000,
            ],
        ]);

        foreach ([
            Backup::ADAPTER_RUSTIC_LOCAL => 1000,
            Backup::ADAPTER_RUSTIC_S3 => 2000,
        ] as $adapter => $repositoryBytes) {
            $state = BackupRepositoryState::query()->where([
                'server_id' => $server->id,
                'adapter' => $adapter,
            ])->firstOrFail();
            $this->assertSame(1, $state->prune_generation);
            $this->assertSame(0, $state->pruned_generation);
            $this->assertSame($repositoryBytes, $state->repository_bytes);
        }
        $this->assertSame(3000, $server->fresh()->repository_backup_bytes);
    }

    public function testFailedDeleteDoesNotMarkRepositoryForPruning(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_delete', [
            'operation' => 'delete',
            'backup_uuid' => $backup->uuid,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => false]);

        $this->assertNotSoftDeleted('backups', ['id' => $backup->id]);
        $this->assertDatabaseMissing('backup_repository_states', ['server_id' => $server->id]);
    }

    public function testDeletingLastBackupOnOldAdapterKeepsRepositoryConfigAvailable(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->node->update(['backupDisk' => Backup::ADAPTER_RUSTIC_LOCAL]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_delete', [
            'operation' => 'delete',
            'backup_uuid' => $backup->uuid,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => true]);

        $this->assertSoftDeleted('backups', ['id' => $backup->id]);
        $this->assertDatabaseHas('backup_repository_states', [
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 1,
        ]);
        $server = $server->fresh()->load('node');
        $usesAdapter = new \ReflectionMethod(RusticConfigController::class, 'serverUsesRusticAdapter');
        $controller = new RusticConfigController();
        $this->assertTrue($usesAdapter->invoke($controller, $server, 's3', false));
        $this->assertFalse($usesAdapter->invoke($controller, $server, 's3', true));
    }

    public function testPartialBulkDeleteMarksOnlyTheSuccessfullyDeletedAdapter(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $local = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_LOCAL,
            'snapshot_id' => 'local-snapshot',
        ]);
        $s3 = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => 's3-snapshot',
        ]);
        $job = $this->job($server->id, $user->id, 'backup_bulk_delete', [
            'operation' => 'bulk_delete',
            'groups' => [
                [
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [['backup_uuid' => $local->uuid, 'snapshot_id' => 'local-snapshot']],
                ],
                [
                    'adapter_type' => Backup::ADAPTER_RUSTIC_S3,
                    'backups' => [['backup_uuid' => $s3->uuid, 'snapshot_id' => 's3-snapshot']],
                ],
            ],
        ]);

        app(BackupJob::class)->processStatusUpdate($job, [
            'successful' => false,
            'backups' => [
                ['backup_uuid' => $local->uuid, 'successful' => true],
                ['backup_uuid' => $s3->uuid, 'successful' => false, 'error' => 'repository busy'],
            ],
        ]);

        $this->assertSoftDeleted('backups', ['id' => $local->id]);
        $this->assertNotSoftDeleted('backups', ['id' => $s3->id]);
        $this->assertDatabaseHas('backup_repository_states', [
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'prune_generation' => 1,
        ]);
        $this->assertDatabaseMissing('backup_repository_states', [
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ]);
    }

    public function testPruneAdvancesOnlyItsCapturedGenerationAndPreservesLaterDeletes(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 2,
            'pruned_generation' => 0,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'target_prune_generation' => 1,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, [
            'successful' => true,
            'repository_size' => 9876,
        ]);

        $state->refresh();
        $this->assertSame(2, $state->prune_generation);
        $this->assertSame(1, $state->pruned_generation);
        $this->assertTrue($state->needsPruning());
        $this->assertTrue($state->hasPendingFollowUp());
        $this->assertNotNull($state->last_pruned_at);
        $this->assertSame(
            BackupRepositoryState::PRUNE_FOLLOW_UP_DELAY_HOURS * 3600,
            $state->follow_up_prune_due_at->getTimestamp() - $state->last_pruned_at->getTimestamp(),
        );
        $this->assertSame(9876, $state->repository_bytes);
        $this->assertSame(9876, $server->fresh()->repository_backup_bytes);
    }

    public function testSuccessfulPrimaryPruneWithoutSizeSchedulesFollowUpAndKeepsHistoricalSize(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['repository_backup_bytes' => 4321]);
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 3,
            'pruned_generation' => 1,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'target_prune_generation' => 3,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => true]);

        $state->refresh();
        $this->assertSame(3, $state->pruned_generation);
        $this->assertFalse($state->needsPruning());
        $this->assertTrue($state->needsMaintenance());
        $this->assertNotNull($state->follow_up_prune_due_at);
        $this->assertSame(4321, $server->fresh()->repository_backup_bytes);
    }

    public function testFailedPruneDoesNotAdvanceMaintenanceState(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 2,
            'pruned_generation' => 1,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'target_prune_generation' => 2,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => false]);

        $this->assertSame(1, $state->fresh()->pruned_generation);
        $this->assertTrue($state->fresh()->needsPruning());
        $this->assertNull($state->fresh()->follow_up_prune_due_at);
        $this->assertNull($state->fresh()->last_pruned_at);
    }

    public function testMatchingSuccessfulFollowUpClearsMarkerButPreservesDeleteRace(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $dueAt = CarbonImmutable::now()->subMinute()->startOfSecond();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 4,
            'pruned_generation' => 3,
            'last_pruned_at' => CarbonImmutable::now()->subDay(),
            'follow_up_prune_due_at' => $dueAt,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_phase' => 'follow_up',
            'target_prune_generation' => 3,
            'target_follow_up_due_at' => $dueAt->getTimestamp(),
        ]);

        app(BackupJob::class)->processStatusUpdate($job, [
            'successful' => true,
            'repository_size' => 555,
        ]);

        $state->refresh();
        $this->assertNull($state->follow_up_prune_due_at);
        $this->assertSame(4, $state->prune_generation);
        $this->assertSame(3, $state->pruned_generation);
        $this->assertTrue($state->needsPruning());
        $this->assertSame(555, $state->repository_bytes);
    }

    public function testFailedFollowUpPreservesExactDueMarker(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $dueAt = CarbonImmutable::now()->subMinute()->startOfSecond();
        $lastPrunedAt = CarbonImmutable::now()->subDay()->startOfSecond();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 3,
            'pruned_generation' => 3,
            'last_pruned_at' => $lastPrunedAt,
            'follow_up_prune_due_at' => $dueAt,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_phase' => 'follow_up',
            'target_prune_generation' => 3,
            'target_follow_up_due_at' => $dueAt->getTimestamp(),
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => false]);

        $state->refresh();
        $this->assertSame($dueAt->getTimestamp(), $state->follow_up_prune_due_at->getTimestamp());
        $this->assertSame($lastPrunedAt->getTimestamp(), $state->last_pruned_at->getTimestamp());
        $this->assertTrue($state->needsMaintenance());
    }

    public function testSupersededSuccessfulFollowUpCannotClearNewMarker(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $capturedDueAt = CarbonImmutable::now()->subMinute()->startOfSecond();
        $currentDueAt = CarbonImmutable::now()->addDay()->startOfSecond();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'prune_generation' => 2,
            'pruned_generation' => 2,
            'last_pruned_at' => CarbonImmutable::now()->subDay(),
            'follow_up_prune_due_at' => $currentDueAt,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'prune_phase' => 'follow_up',
            'target_prune_generation' => 2,
            'target_follow_up_due_at' => $capturedDueAt->getTimestamp(),
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => true]);

        $this->assertSame(
            $currentDueAt->getTimestamp(),
            $state->fresh()->follow_up_prune_due_at->getTimestamp(),
        );
    }

    public function testFailedManualBaselineRemainsUnknown(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $job = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_phase' => 'primary',
            'target_prune_generation' => 0,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => false]);

        $state->refresh();
        $this->assertFalse($state->hasEstablishedBaseline());
        $this->assertFalse($state->needsMaintenance());
        $this->assertNull($state->follow_up_prune_due_at);
    }

    public function testManualBaselineBecomesCleanOnlyAfterMatchingFollowUp(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $state = BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $primary = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_phase' => 'primary',
            'target_prune_generation' => 0,
        ]);

        app(BackupJob::class)->processStatusUpdate($primary, ['successful' => true]);
        $state->refresh();
        $this->assertTrue($state->hasEstablishedBaseline());
        $this->assertTrue($state->hasPendingFollowUp());

        $followUp = $this->job($server->id, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_phase' => 'follow_up',
            'target_prune_generation' => 0,
            'target_follow_up_due_at' => $state->follow_up_prune_due_at->getTimestamp(),
        ]);
        app(BackupJob::class)->processStatusUpdate($followUp, ['successful' => true]);

        $state->refresh();
        $this->assertTrue($state->hasEstablishedBaseline());
        $this->assertFalse($state->needsMaintenance());
    }

    private function job(int $serverId, int $userId, string $type, array $data): ElytraJob
    {
        return ElytraJob::create([
            'server_id' => $serverId,
            'user_id' => $userId,
            'job_type' => $type,
            'job_data' => $data,
            'status' => ElytraJob::STATUS_RUNNING,
        ]);
    }
}

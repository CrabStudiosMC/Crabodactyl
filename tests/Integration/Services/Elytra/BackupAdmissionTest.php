<?php

namespace Pterodactyl\Tests\Integration\Services\Elytra;

use Mockery as m;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\BackupRepositoryState;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Services\Elytra\Jobs\BackupJob;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Exceptions\Service\Backup\TooManyBackupsException;
use Pterodactyl\Exceptions\Service\Backup\BackupOperationConflictException;

class BackupAdmissionTest extends IntegrationTestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('mismatchedBackupJobIdentityProvider')]
    public function testBackupJobTypeCannotBePairedWithAnotherValidOperation(
        string $jobType,
        string $payloadType,
    ): void {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('a', 64),
        ]);

        try {
            $this->service()->queueJob($server, $jobType, $this->payloadFor($payloadType, $backup), $user);
            $this->fail("{$jobType} accepted the {$payloadType} payload.");
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('job_type', $exception->errors());
        }

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
        $this->assertNull($server->fresh()->status);
    }

    public static function mismatchedBackupJobIdentityProvider(): array
    {
        return [
            'create type with delete operation' => ['backup_create', 'backup_delete'],
            'delete type with bulk-delete operation' => ['backup_delete', 'backup_bulk_delete'],
            'bulk-delete type with restore operation' => ['backup_bulk_delete', 'backup_restore'],
            'restore type with delete-all operation' => ['backup_restore', 'backup_delete_all'],
            'delete-all type with prune operation' => ['backup_delete_all', 'backup_prune'],
            'prune type with integrity operation' => ['backup_prune', 'backup_integrity'],
            'integrity type with create operation' => ['backup_integrity', 'backup_create'],
        ];
    }

    public function testBulkDeleteRejectsADuplicateUuidAcrossGroupsBeforePersistingAJob(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('b', 64),
        ]);

        try {
            $this->service()->queueJob($server, 'backup_bulk_delete', [
                'operation' => 'bulk_delete',
                'groups' => [
                    [
                        'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                        'backups' => [[
                            'backup_uuid' => $backup->uuid,
                            'snapshot_id' => $backup->snapshot_id,
                        ]],
                    ],
                    [
                        'adapter_type' => Backup::ADAPTER_RUSTIC_S3,
                        'backups' => [[
                            'backup_uuid' => $backup->uuid,
                            'snapshot_id' => $backup->snapshot_id,
                        ]],
                    ],
                ],
            ], $user);
            $this->fail('A duplicate backup UUID was accepted across bulk-delete groups.');
        } catch (ValidationException $exception) {
            $this->assertNotEmpty($exception->errors());
        }

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testCreateAdmissionPersistsRepositoryIdentityBeforeDaemonSubmission(): void
    {
        [$user, $server] = $this->generateTestAccount();

        $this->service()->queueJob($server, 'backup_create', [
            'operation' => 'create',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $this->assertDatabaseHas('backup_repository_states', [
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $this->assertSame(0, $server->backups()->count());
    }

    public function testSuccessfulRetiredAdapterBackupBlocksRusticDeleteAll(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_successful' => true,
        ]);
        Backup::query()->whereKey($backup->id)->update(['disk' => 's3']);

        $this->expectException(BackupOperationConflictException::class);
        $this->expectExceptionMessage('successful backups using a legacy storage adapter');
        $this->service()->queueJob(
            $server,
            'backup_delete_all',
            ['operation' => 'delete_all'],
            $user,
        );
    }

    public function testCreateIsRejectedCentrallyWhenBackupsAreDisabled(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 0]);

        try {
            $this->service()->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);
            $this->fail('A disabled server accepted a backup creation job.');
        } catch (TooManyBackupsException $exception) {
            $this->assertSame('Backups are disabled for this server.', $exception->getMessage());
        }

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('activeStatusProvider')]
    public function testEveryActiveCreateReservesAQuotaSlot(string $status): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 2]);
        Backup::factory()->create(['server_id' => $server->id]);
        $this->activeJob($server, $user->id, 'backup_create', $this->createPayload(), $status);

        try {
            $this->service()->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);
            $this->fail('A second create was admitted after all quota slots were reserved.');
        } catch (TooManyBackupsException $exception) {
            $this->assertStringContainsString('limit of 2 backups', $exception->getMessage());
        }

        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public static function activeStatusProvider(): array
    {
        return [
            'pending' => [ElytraJob::STATUS_PENDING],
            'submitted' => [ElytraJob::STATUS_SUBMITTED],
            'running' => [ElytraJob::STATUS_RUNNING],
        ];
    }

    public function testCreateIsRejectedAtTheConservativeRepositoryStorageLimit(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update([
            'backup_storage_limit' => 500,
            'repository_backup_bytes' => 500 * 1024 * 1024,
        ]);

        try {
            $this->service()->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);
            $this->fail('A backup was admitted at the configured repository storage limit.');
        } catch (TooManyBackupsException $exception) {
            $this->assertSame(
                'Cannot create a new backup, this server has reached its storage limit of 500 MB.',
                $exception->getMessage(),
            );
        }

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('activeStatusProvider')]
    public function testStorageLimitedServerAdmitsOnlyOneCreateAtATime(string $status): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update([
            'backup_storage_limit' => 500,
            'repository_backup_bytes' => 100 * 1024 * 1024,
        ]);
        $this->activeJob($server, $user->id, 'backup_create', $this->createPayload(), $status);

        try {
            $this->service()->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);
            $this->fail('A concurrent storage-limited backup creation was admitted.');
        } catch (BackupOperationConflictException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
            $this->assertStringContainsString('repository storage usage can be measured', $exception->getMessage());
        }

        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testStorageLimitedCreateIsAdmittedBelowTheLimitWhenNoCreateIsActive(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update([
            'backup_storage_limit' => 500,
            'repository_backup_bytes' => 499 * 1024 * 1024,
        ]);

        $job = $this->service()->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);

        $this->assertSame(ElytraJob::STATUS_PENDING, $job->status);
    }

    public function testAutomaticCreateCanReserveAConservativeUnlockedRotation(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 2]);
        Backup::factory()->create(['server_id' => $server->id, 'is_locked' => true]);
        Backup::factory()->create(['server_id' => $server->id, 'is_locked' => false]);

        $first = $this->service()->queueJob($server->fresh(), 'backup_create', [
            ...$this->createPayload(),
            'is_automatic' => true,
        ], $user);

        $this->assertSame(ElytraJob::STATUS_PENDING, $first->status);

        try {
            $this->service()->queueJob($server->fresh(), 'backup_create', [
                ...$this->createPayload(),
                'is_automatic' => true,
            ], $user);
            $this->fail('A second automatic create reused the same single rotation candidate.');
        } catch (TooManyBackupsException $exception) {
            $this->assertStringContainsString('not enough unlocked backups', $exception->getMessage());
        }
    }

    public function testAutomaticRotationDoesNotReserveABackupAlreadyBeingDeleted(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 1]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_locked' => false,
            'snapshot_id' => str_repeat('a', 64),
        ]);
        $this->activeJob($server, $user->id, 'backup_delete', [
            'operation' => 'delete',
            'backup_uuid' => $backup->uuid,
            'snapshot_id' => $backup->snapshot_id,
        ]);

        $this->expectException(TooManyBackupsException::class);
        $this->expectExceptionMessage('not enough unlocked backups');
        $this->service()->queueJob($server->fresh(), 'backup_create', [
            ...$this->createPayload(),
            'is_automatic' => true,
        ], $user);
    }

    public function testConcurrentAutomaticCompletionsRotateDistinctPreAdmissionBackups(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 3]);
        $oldest = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('1', 64),
        ]);
        $nextOldest = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('2', 64),
        ]);
        $mustRemain = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('3', 64),
        ]);
        $service = $this->service();
        $first = $service->queueJob($server->fresh(), 'backup_create', [
            ...$this->createPayload(),
            'is_automatic' => true,
            'name' => 'Concurrent automatic one',
        ], $user);
        $second = $service->queueJob($server->fresh(), 'backup_create', [
            ...$this->createPayload(),
            'is_automatic' => true,
            'name' => 'Concurrent automatic two',
        ], $user);

        $this->assertSame($mustRemain->id, $first->job_data['rotation_max_backup_id']);
        $this->assertSame($mustRemain->id, $second->job_data['rotation_max_backup_id']);

        $handler = app(BackupJob::class);
        $handler->processStatusUpdate($first, [
            'successful' => true,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'snapshot_id' => str_repeat('a', 64),
        ]);
        $handler->processStatusUpdate($second, [
            'successful' => true,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'snapshot_id' => str_repeat('b', 64),
        ]);

        $rotationTargets = ElytraJob::query()
            ->where('server_id', $server->id)
            ->where('job_type', 'backup_delete')
            ->get()
            ->pluck('job_data')
            ->pluck('backup_uuid')
            ->sort()
            ->values()
            ->all();

        $this->assertSame(collect([$oldest->uuid, $nextOldest->uuid])->sort()->values()->all(), $rotationTargets);
        $this->assertDatabaseMissing('elytra_jobs', [
            'server_id' => $server->id,
            'job_type' => 'backup_delete',
            'job_data->backup_uuid' => $mustRemain->uuid,
        ]);
        $this->assertDatabaseHas('backups', [
            'uuid' => $first->job_data['backup_uuid'],
            'deleted_at' => null,
        ]);
        $this->assertDatabaseHas('backups', [
            'uuid' => $second->job_data['backup_uuid'],
            'deleted_at' => null,
        ]);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('mutationTypeProvider')]
    public function testDeleteAllIsBlockedByEveryActiveBackupMutation(string $activeType): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('b', 64),
        ]);
        $this->activeJob($server, $user->id, $activeType, $this->payloadFor($activeType, $backup));

        try {
            $this->service()->queueJob($server, 'backup_delete_all', ['operation' => 'delete_all'], $user);
            $this->fail("delete_all was admitted behind active {$activeType}.");
        } catch (BackupOperationConflictException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
            $this->assertStringContainsString('another backup operation is active', $exception->getMessage());
        }

        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('mutationTypeProvider')]
    public function testActiveDeleteAllBlocksEveryNewBackupMutation(string $requestedType): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => str_repeat('c', 64),
        ]);
        $this->activeJob($server, $user->id, 'backup_delete_all', [
            'operation' => 'delete_all',
            'backups' => [],
        ]);

        try {
            $this->service()->queueJob($server, $requestedType, $this->payloadFor($requestedType, $backup), $user);
            $this->fail("{$requestedType} was admitted while delete_all was active.");
        } catch (BackupOperationConflictException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
        }

        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
        $this->assertNull($server->fresh()->status);
    }

    public static function mutationTypeProvider(): array
    {
        return [
            'create' => ['backup_create'],
            'delete' => ['backup_delete'],
            'bulk delete' => ['backup_bulk_delete'],
            'restore' => ['backup_restore'],
            'prune' => ['backup_prune'],
            'delete all' => ['backup_delete_all'],
        ];
    }

    public function testDeleteAllCaptureAndIdempotentReplayUseOneImmutableTargetSet(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $first = Backup::factory()->create(['server_id' => $server->id]);
        $second = Backup::factory()->create(['server_id' => $server->id]);
        $requestId = (string) Str::uuid();
        $service = $this->service();

        $job = $service->queueJob(
            $server,
            'backup_delete_all',
            ['operation' => 'delete_all'],
            $user,
            $requestId,
        );
        $capturedTargets = $job->job_data['backups'];

        $this->assertSame([$first->uuid, $second->uuid], array_column($capturedTargets, 'uuid'));

        $sameJob = $service->queueJob(
            $server,
            'backup_delete_all',
            ['operation' => 'delete_all'],
            $user,
            $requestId,
        );

        $this->assertTrue($sameJob->is($job));
        // MySQL reorders JSON object keys. Preserve the order of the target list.
        $this->assertSame(
            array_map(Arr::sortRecursive(...), $capturedTargets),
            array_map(Arr::sortRecursive(...), $sameJob->job_data['backups']),
        );
        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());

        $this->expectException(BackupOperationConflictException::class);
        $service->queueJob($server, 'backup_create', $this->createPayload(), $user);
    }

    public function testDeleteAllRejectsLegacyAdapterRowsBeforeCreatingAJob(): void
    {
        [$user, $server] = $this->generateTestAccount();
        Backup::withoutEvents(fn () => Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => 's3',
        ]));

        try {
            $this->service()->queueJob($server, 'backup_delete_all', ['operation' => 'delete_all'], $user);
            $this->fail('Delete-all queued a request that Elytra cannot represent safely.');
        } catch (BackupOperationConflictException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
            $this->assertStringContainsString('legacy storage adapter', $exception->getMessage());
        }

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testIdempotentCreateReplayDoesNotConsumeASecondQuotaSlot(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 1]);
        $requestId = (string) Str::uuid();
        $service = $this->service();

        $first = $service->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user, $requestId);
        $replay = $service->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user, $requestId);

        $this->assertTrue($replay->is($first));
        $this->assertSame(Arr::sortRecursive($first->job_data), Arr::sortRecursive($replay->job_data));
        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());

        $this->expectException(TooManyBackupsException::class);
        $service->queueJob($server->fresh(), 'backup_create', $this->createPayload(), $user);
    }

    public function testUniquePruneRequestStillDeduplicatesAnActiveAdapterJob(): void
    {
        [$user, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 3,
            'pruned_generation' => 1,
        ]);
        $active = $this->activeJob($server, $user->id, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'target_prune_generation' => 2,
            'prune_phase' => 'primary',
        ]);

        $result = $this->service()->queueJob(
            $server,
            'backup_prune',
            ['operation' => 'prune', 'adapter' => Backup::ADAPTER_RUSTIC_S3],
            $user,
            (string) Str::uuid(),
        );

        $this->assertTrue($result->is($active));
        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testEarlyManualPruneCannotPostponeTheDurableFollowUpWindow(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $dueAt = now()->addHours(12)->startOfSecond();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'prune_generation' => 4,
            'pruned_generation' => 4,
            'last_pruned_at' => now()->subHours(12),
            'follow_up_prune_due_at' => $dueAt,
        ]);

        try {
            $this->service()->queueJob($server, 'backup_prune', [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            ], $user);
            $this->fail('An early primary prune was allowed to postpone the follow-up window.');
        } catch (BackupOperationConflictException $exception) {
            $this->assertStringContainsString('safety window', $exception->getMessage());
            $this->assertStringContainsString($dueAt->toIso8601String(), $exception->getMessage());
        }

        $state = BackupRepositoryState::query()
            ->where('server_id', $server->id)
            ->where('adapter', Backup::ADAPTER_RUSTIC_LOCAL)
            ->firstOrFail();
        $this->assertTrue($state->follow_up_prune_due_at->equalTo($dueAt));
        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    private function service(): ElytraJobService
    {
        return new ElytraJobService(m::mock(ElytraRepository::class));
    }

    private function createPayload(): array
    {
        return [
            'operation' => 'create',
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
        ];
    }

    private function payloadFor(string $jobType, Backup $backup): array
    {
        return match ($jobType) {
            'backup_create' => $this->createPayload(),
            'backup_delete' => [
                'operation' => 'delete',
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => $backup->snapshot_id,
            ],
            'backup_bulk_delete' => [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => $backup->disk,
                    'backups' => [[
                        'backup_uuid' => $backup->uuid,
                        'snapshot_id' => $backup->snapshot_id,
                    ]],
                ]],
            ],
            'backup_restore' => [
                'operation' => 'restore',
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => $backup->snapshot_id,
            ],
            'backup_prune' => [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            ],
            'backup_delete_all' => ['operation' => 'delete_all'],
            'backup_integrity' => ['operation' => 'integrity', 'mode' => 'index'],
            default => throw new \InvalidArgumentException("Unknown backup job type: {$jobType}"),
        };
    }

    private function activeJob(
        Server $server,
        int $userId,
        string $jobType,
        array $jobData,
        string $status = ElytraJob::STATUS_PENDING,
    ): ElytraJob {
        return ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $userId,
            'job_type' => $jobType,
            'job_data' => $jobData,
            'status' => $status,
            'progress' => 0,
        ]);
    }
}

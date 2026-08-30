<?php

namespace Pterodactyl\Tests\Integration\Services\Elytra;

use Mockery as m;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Services\Elytra\Jobs\BackupJob;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Pterodactyl\Exceptions\Service\Backup\BackupLockedException;
use Pterodactyl\Exceptions\Http\Server\ServerStateConflictException;

class BackupJobScopingTest extends IntegrationTestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('singleBackupOperationProvider')]
    public function testForeignBackupIsRejectedBeforeTheDaemonCall(string $jobType, string $operation, string $_elytraJobType): void
    {
        [$user, $server] = $this->generateTestAccount();
        $foreignServer = $this->createServerModel(['owner_id' => $user->id]);
        $foreignBackup = Backup::factory()->create([
            'server_id' => $foreignServer->id,
            'snapshot_id' => 'foreign-snapshot',
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $this->expectException(ModelNotFoundException::class);

        (new ElytraJobService($repository))->submitJob(
            $server,
            $jobType,
            [
                'operation' => $operation,
                'backup_uuid' => $foreignBackup->uuid,
                'snapshot_id' => 'attacker-controlled-snapshot',
            ],
            $user
        );
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('singleBackupOperationProvider')]
    public function testSameServerBackupUsesTrustedModelData(string $jobType, string $operation, string $elytraJobType): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => 'trusted-snapshot',
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')
            ->with(m::on(fn (Server $value) => $value->is($server)))
            ->andReturnSelf();
        $repository->expects('createJob')
            ->with($elytraJobType, m::on(fn (array $data) => $data['server_id'] === $server->uuid
                && $data['backup_uuid'] === $backup->uuid
                && $data['snapshot_id'] === 'trusted-snapshot'
                && $data['adapter_type'] === Backup::ADAPTER_RUSTIC_S3), m::type('string'))
            ->andReturn(['job_id' => (string) \Illuminate\Support\Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob(
            $server,
            $jobType,
            [
                'operation' => $operation,
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => 'attacker-controlled-snapshot',
            ],
            $user
        );

        $this->assertSame('submitted', $result['status']);
    }

    public function testBulkDeleteRejectsAGroupContainingAForeignBackupBeforeTheDaemonCall(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $foreignServer = $this->createServerModel(['owner_id' => $user->id]);
        $localSnapshot = str_repeat('a', 64);
        $foreignSnapshot = str_repeat('b', 64);
        $localBackup = Backup::factory()->create(['server_id' => $server->id, 'snapshot_id' => $localSnapshot]);
        $foreignBackup = Backup::factory()->create(['server_id' => $foreignServer->id, 'snapshot_id' => $foreignSnapshot]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $this->expectException(ModelNotFoundException::class);

        (new ElytraJobService($repository))->submitJob(
            $server,
            'backup_bulk_delete',
            [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [
                        ['backup_uuid' => $localBackup->uuid, 'snapshot_id' => $localSnapshot],
                        ['backup_uuid' => $foreignBackup->uuid, 'snapshot_id' => $foreignSnapshot],
                    ],
                ]],
            ],
            $user
        );
    }

    public function testBulkDeleteRebuildsDaemonGroupsFromSameServerBackups(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $snapshotId = str_repeat('c', 64);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => $snapshotId,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')
            ->with(m::on(fn (Server $value) => $value->is($server)))
            ->andReturnSelf();
        $repository->expects('createJob')
            ->with('backup_bulk_delete', m::on(fn (array $data) => $data === [
                'server_id' => $server->uuid,
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_S3,
                    'backups' => [[
                        'backup_uuid' => $backup->uuid,
                        'snapshot_id' => $snapshotId,
                    ]],
                ]],
            ]), m::type('string'))
            ->andReturn(['job_id' => (string) \Illuminate\Support\Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob(
            $server,
            'backup_bulk_delete',
            [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [[
                        'backup_uuid' => $backup->uuid,
                        'snapshot_id' => 'attacker-controlled-snapshot',
                    ]],
                ]],
            ],
            $user
        );

        $this->assertSame('submitted', $result['status']);
    }

    public function testBulkDeleteAllowsAFailedBackupWithoutASnapshot(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_successful' => false,
            'snapshot_id' => null,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')
            ->once()
            ->with('backup_bulk_delete', m::on(fn (array $data) => $data['groups'][0]['backups'][0] === [
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => '',
            ]), m::type('string'))
            ->andReturn(['job_id' => (string) \Illuminate\Support\Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_bulk_delete', [
            'operation' => 'bulk_delete',
            'groups' => [[
                'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                'backups' => [['backup_uuid' => $backup->uuid, 'snapshot_id' => null]],
            ]],
        ], $user);

        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $result['status']);
    }

    public function testBulkDeleteRejectsASuccessfulBackupWithoutASnapshotBeforeTheDaemonCall(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_successful' => true,
            'snapshot_id' => null,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $this->expectException(\LogicException::class);
        (new ElytraJobService($repository))->submitJob($server, 'backup_bulk_delete', [
            'operation' => 'bulk_delete',
            'groups' => [[
                'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                'backups' => [['backup_uuid' => $backup->uuid, 'snapshot_id' => null]],
            ]],
        ], $user);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('lockedDeleteOperationProvider')]
    public function testLockedBackupsAreRejectedBeforeAnyDaemonDelete(string $jobType, array $jobData): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_locked' => true,
            'snapshot_id' => str_repeat('d', 64),
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');
        $jobData = array_replace_recursive($jobData, [
            'backup_uuid' => $backup->uuid,
        ]);
        if ($jobType === 'backup_bulk_delete') {
            $jobData['groups'][0]['backups'][0] = [
                'backup_uuid' => $backup->uuid,
                'snapshot_id' => $backup->snapshot_id,
            ];
            unset($jobData['backup_uuid']);
        }

        $this->expectException(BackupLockedException::class);
        (new ElytraJobService($repository))->submitJob($server, $jobType, $jobData, $user);
    }

    public static function lockedDeleteOperationProvider(): array
    {
        return [
            'single delete' => ['backup_delete', ['operation' => 'delete']],
            'bulk delete' => ['backup_bulk_delete', [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [[]],
                ]],
            ]],
            'delete all' => ['backup_delete_all', ['operation' => 'delete_all']],
        ];
    }

    public function testJobFormattingDoesNotExposeAForeignBackup(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $foreignServer = $this->createServerModel(['owner_id' => $user->id]);
        $foreignBackup = Backup::factory()->create(['server_id' => $foreignServer->id]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_delete',
            'job_data' => [
                'operation' => 'delete',
                'backup_uuid' => $foreignBackup->uuid,
            ],
            'status' => ElytraJob::STATUS_RUNNING,
        ]);

        $response = app(BackupJob::class)->formatJobResponse($job);

        $this->assertArrayNotHasKey('backup', $response);
    }

    public function testDeleteCompletionCannotDeleteAForeignBackup(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $foreignServer = $this->createServerModel(['owner_id' => $user->id]);
        $foreignBackup = Backup::factory()->create(['server_id' => $foreignServer->id]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_delete',
            'job_data' => [
                'operation' => 'delete',
                'backup_uuid' => $foreignBackup->uuid,
            ],
            'status' => ElytraJob::STATUS_RUNNING,
        ]);

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => true]);

        $this->assertDatabaseHas('backups', [
            'id' => $foreignBackup->id,
            'server_id' => $foreignServer->id,
            'deleted_at' => null,
        ]);
    }

    public function testBulkDeleteCompletionRejectsResultsOutsideTheImmutableRequest(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $requested = Backup::factory()->create(['server_id' => $server->id]);
        $unrequested = Backup::factory()->create(['server_id' => $server->id]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_bulk_delete',
            'job_data' => [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [[
                        'backup_uuid' => $requested->uuid,
                        'snapshot_id' => 'requested-snapshot',
                    ]],
                ]],
            ],
            'status' => ElytraJob::STATUS_RUNNING,
        ]);

        try {
            app(BackupJob::class)->processStatusUpdate($job, [
                'successful' => true,
                'backups' => [[
                    'backup_uuid' => $unrequested->uuid,
                    'successful' => true,
                ]],
            ]);
            $this->fail('An off-request bulk deletion result was accepted.');
        } catch (\UnexpectedValueException) {
            // Expected: no side effect may run before the complete result set is validated.
        }

        $this->assertDatabaseHas('backups', ['id' => $requested->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('backups', ['id' => $unrequested->id, 'deleted_at' => null]);
    }

    public function testBulkDeleteCompletionRejectsAnIncompleteResultSetBeforeDeletingRows(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $first = Backup::factory()->create(['server_id' => $server->id]);
        $second = Backup::factory()->create(['server_id' => $server->id]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_bulk_delete',
            'job_data' => [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'backups' => [
                        ['backup_uuid' => $first->uuid, 'snapshot_id' => 'first-snapshot'],
                        ['backup_uuid' => $second->uuid, 'snapshot_id' => 'second-snapshot'],
                    ],
                ]],
            ],
            'status' => ElytraJob::STATUS_RUNNING,
        ]);

        try {
            app(BackupJob::class)->processStatusUpdate($job, [
                'successful' => true,
                'backups' => [[
                    'backup_uuid' => $first->uuid,
                    'successful' => true,
                ]],
            ]);
            $this->fail('An incomplete bulk deletion result was accepted.');
        } catch (\UnexpectedValueException) {
            // Expected.
        }

        $this->assertDatabaseHas('backups', ['id' => $first->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('backups', ['id' => $second->id, 'deleted_at' => null]);
    }

    public function testDurableRestoreClaimsAndTerminalCallbackReleasesServerConflictState(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => 'trusted-snapshot',
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andReturn(['job_id' => 'restore-daemon-id']);
        $service = new ElytraJobService($repository);

        $response = $service->submitJob($server, 'backup_restore', [
            'operation' => 'restore',
            'backup_uuid' => $backup->uuid,
            'truncate_directory' => true,
        ], $user);

        $job = ElytraJob::query()->where('uuid', $response['job_id'])->firstOrFail();
        $this->assertSame(Server::STATUS_RESTORING_BACKUP, $server->fresh()->status);

        $service->updateJobStatus('restore-daemon-id', [
            'request_id' => $job->uuid,
            'sequence' => 1,
            'job_type' => 'backup_restore',
            'status' => ElytraJob::STATUS_COMPLETED,
            'successful' => true,
            'restored' => true,
        ], $server->node);

        $this->assertSame(ElytraJob::STATUS_COMPLETED, $job->fresh()->status);
        $this->assertNull($server->fresh()->status);
    }

    public function testUnrelatedSecondRestoreCannotQueueBehindExistingRestoreState(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $first = Backup::factory()->create(['server_id' => $server->id, 'snapshot_id' => 'snapshot-one']);
        $second = Backup::factory()->create(['server_id' => $server->id, 'snapshot_id' => 'snapshot-two']);
        $service = new ElytraJobService(m::mock(ElytraRepository::class));

        $firstJob = $service->queueJob($server, 'backup_restore', [
            'operation' => 'restore',
            'backup_uuid' => $first->uuid,
        ], $user);

        try {
            $service->queueJob($server->fresh(), 'backup_restore', [
                'operation' => 'restore',
                'backup_uuid' => $second->uuid,
            ], $user);
            $this->fail('A second unrelated restore was queued behind the active restore.');
        } catch (ServerStateConflictException) {
            $this->addToAssertionCount(1);
        } finally {
            // IntegrationTestCase deliberately shares its database across tests.
            // Do not leave an active durable job for reconciliation tests later
            // in the suite to discover.
            $firstJob->delete();
            $server->update(['status' => null]);
        }
    }

    public static function singleBackupOperationProvider(): array
    {
        return [
            ['backup_delete', 'delete', 'backup_delete'],
            ['backup_restore', 'restore', 'backup_restore'],
        ];
    }
}

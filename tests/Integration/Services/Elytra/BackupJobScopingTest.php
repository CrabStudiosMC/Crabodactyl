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
                && $data['adapter_type'] === Backup::ADAPTER_RUSTIC_S3))
            ->andReturn(['job_id' => 'elytra-job-id']);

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
        $localBackup = Backup::factory()->create(['server_id' => $server->id, 'snapshot_id' => 'local-snapshot']);
        $foreignBackup = Backup::factory()->create(['server_id' => $foreignServer->id, 'snapshot_id' => 'foreign-snapshot']);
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
                        ['backup_uuid' => $localBackup->uuid, 'snapshot_id' => 'local-snapshot'],
                        ['backup_uuid' => $foreignBackup->uuid, 'snapshot_id' => 'foreign-snapshot'],
                    ],
                ]],
            ],
            $user
        );
    }

    public function testBulkDeleteRebuildsDaemonGroupsFromSameServerBackups(): void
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
            ->with('backup_bulk_delete', m::on(fn (array $data) => $data === [
                'server_id' => $server->uuid,
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => Backup::ADAPTER_RUSTIC_S3,
                    'backups' => [[
                        'backup_uuid' => $backup->uuid,
                        'snapshot_id' => 'trusted-snapshot',
                    ]],
                ]],
            ]))
            ->andReturn(['job_id' => 'elytra-job-id']);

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

    public static function singleBackupOperationProvider(): array
    {
        return [
            ['backup_delete', 'delete', 'backup_delete'],
            ['backup_restore', 'restore', 'backup_restore'],
        ];
    }
}

<?php

namespace Pterodactyl\Tests\Integration\Console\Commands\Maintenance;

use Mockery as m;
use Carbon\CarbonImmutable;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\BackupRepositoryState;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class PruneRusticReposCommandTest extends IntegrationTestCase
{
    public function testSchedulerUsesDurableDirtyStateInsteadOfSnapshotByteArithmetic(): void
    {
        [$user, $dirtyServer] = $this->generateTestAccount();
        $dirtyServer->update(['repository_backup_bytes' => 500 * 1024 * 1024 * 1024]);
        BackupRepositoryState::create([
            'server_id' => $dirtyServer->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 4,
            'pruned_generation' => 3,
        ]);

        [, $cleanServer] = $this->generateTestAccount();
        $cleanServer->update(['repository_backup_bytes' => 900 * 1024 * 1024 * 1024]);
        BackupRepositoryState::create([
            'server_id' => $cleanServer->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 7,
            'pruned_generation' => 7,
        ]);

        // A pre-deployment repository has no generation state. It is surfaced
        // as unknown in the UI but must not trigger an automatic fleet-wide prune.
        [, $unknownServer] = $this->generateTestAccount();
        $unknownServer->update(['repository_backup_bytes' => 700 * 1024 * 1024 * 1024]);

        $service = $this->mock(ElytraJobService::class);
        $service->expects('submitJob')
            ->once()
            ->with(
                m::on(fn (Server $server) => $server->is($dirtyServer)),
                'backup_prune',
                ['operation' => 'prune', 'adapter' => Backup::ADAPTER_RUSTIC_S3],
                m::on(fn ($actor) => $actor->is($user)),
            )
            ->andReturn(['job_id' => 'existing-or-new-prune']);

        $this->artisan('p:maintenance:prune-rustic-repos')
            ->expectsOutput('Prune scan complete: submitted=1, skipped=0')
            ->assertSuccessful();
    }

    public function testSchedulerSubmitsEachDirtyAdapterIndependently(): void
    {
        [$user, $server] = $this->generateTestAccount();
        foreach ([Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3] as $adapter) {
            BackupRepositoryState::create([
                'server_id' => $server->id,
                'adapter' => $adapter,
                'prune_generation' => 2,
                'pruned_generation' => 1,
            ]);
        }

        $service = $this->mock(ElytraJobService::class);
        $service->expects('submitJob')
            ->twice()
            ->with(
                m::on(fn (Server $candidate) => $candidate->is($server)),
                'backup_prune',
                m::on(fn (array $data) => in_array($data['adapter'], [
                    Backup::ADAPTER_RUSTIC_LOCAL,
                    Backup::ADAPTER_RUSTIC_S3,
                ], true)),
                m::on(fn ($actor) => $actor->is($user)),
            )
            ->andReturn(['job_id' => 'adapter-prune']);

        $this->artisan('p:maintenance:prune-rustic-repos')
            ->expectsOutput('Prune scan complete: submitted=2, skipped=0')
            ->assertSuccessful();
    }

    public function testSchedulerSubmitsDueFollowUpButNotFutureFollowUp(): void
    {
        [$user, $dueServer] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $dueServer->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 3,
            'pruned_generation' => 3,
            'last_pruned_at' => CarbonImmutable::now()->subDay(),
            'follow_up_prune_due_at' => CarbonImmutable::now()->subMinute(),
        ]);

        [, $futureServer] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $futureServer->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 4,
            'pruned_generation' => 4,
            'last_pruned_at' => CarbonImmutable::now(),
            'follow_up_prune_due_at' => CarbonImmutable::now()->addHour(),
        ]);

        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->with(
                m::on(fn (Server $server) => $server->is($dueServer)),
                'backup_prune',
                ['operation' => 'prune', 'adapter' => Backup::ADAPTER_RUSTIC_S3],
                m::on(fn ($actor) => $actor->is($user)),
            )
            ->andReturn(['job_id' => 'due-follow-up']);

        $this->artisan('p:maintenance:prune-rustic-repos')
            ->expectsOutput('Prune scan complete: submitted=1, skipped=0')
            ->assertSuccessful();
    }

    public function testDryRunDoesNotSubmitWork(): void
    {
        [, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            'prune_generation' => 1,
            'pruned_generation' => 0,
        ]);

        $this->mock(ElytraJobService::class)->shouldNotReceive('submitJob');

        $this->artisan('p:maintenance:prune-rustic-repos', ['--dry-run' => true])
            ->assertSuccessful();
    }
}

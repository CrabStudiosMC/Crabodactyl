<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Pterodactyl\Models\Backup;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class BackupAdmissionTest extends ClientApiIntegrationTestCase
{
    public function testDedicatedAndGenericCreateEndpointsShareActiveCreateCapacity(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 1]);
        ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_create',
            'job_data' => [
                'operation' => 'create',
                'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
            ],
            'status' => ElytraJob::STATUS_PENDING,
            'progress' => 0,
        ]);
        $this->mock(ElytraRepository::class)->shouldNotReceive('createJob');

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups'), [
                'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
                'name' => 'Dedicated endpoint',
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Cannot create a new backup, this server has reached its limit of 1 backups.');

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_create',
                'job_data' => [
                    'operation' => 'create',
                    'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
                    'name' => 'Generic endpoint',
                ],
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Cannot create a new backup, this server has reached its limit of 1 backups.');

        $this->assertSame(1, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testGenericEndpointCannotBypassDisabledBackups(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['backup_limit' => 0]);
        $this->mock(ElytraRepository::class)->shouldNotReceive('createJob');

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_create',
                'job_data' => [
                    'operation' => 'create',
                    'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
                ],
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Backups are disabled for this server.');

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }
}

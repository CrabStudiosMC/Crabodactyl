<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server;

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\Queue;
use Pterodactyl\Jobs\Server\ApplyEggChangeJob;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\EggVariable;
use Pterodactyl\Models\Permission;
use Pterodactyl\Models\ServerOperation;
use Pterodactyl\Models\ServerVariable;
use Pterodactyl\Services\Servers\ReinstallServerService;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class EggChangePermissionsTest extends ClientApiIntegrationTestCase
{
    public function testSoftwarePermissionAllowsDefaultsButDoesNotAllowIndependentActions(): void
    {
        Queue::fake();
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_STARTUP_SOFTWARE]);
        $egg = $this->createTargetEgg($server->nest_id);
        $url = $this->link($server, 'settings/egg/apply');
        $target = ['egg_id' => $egg->id, 'nest_id' => $egg->nest_id];

        foreach ([
            ['startup_command' => 'java -jar other.jar'],
            ['docker_image' => 'example/java:25'],
            ['environment' => ['DISPLAY_NAME' => 'Example']],
            ['should_backup' => true],
            ['should_wipe' => true],
        ] as $overrides) {
            $this->actingAs($user)->postJson($url, $target + $overrides)->assertForbidden();
        }
        Queue::assertNotPushed(ApplyEggChangeJob::class);

        $this->actingAs($user)->postJson($url, $target + [
            'startup_command' => $egg->startup,
            'docker_image' => 'example/java:21',
        ])->assertAccepted();

        Queue::assertPushed(
            ApplyEggChangeJob::class,
            fn (ApplyEggChangeJob $job) => $job->startupCommand === null && $job->dockerImage === null,
        );
    }

    public function testPreviewAndApplyRespectVariableVisibilityAndEditability(): void
    {
        Queue::fake();
        [$user, $server] = $this->generateTestAccount([
            Permission::ACTION_STARTUP_SOFTWARE,
            Permission::ACTION_STARTUP_UPDATE,
        ]);
        $egg = $this->createTargetEgg($server->nest_id);
        $hidden = EggVariable::factory()->create([
            'egg_id' => $egg->id,
            'env_variable' => 'PRIVATE_OPTION',
            'default_value' => 'private-default',
        ]);
        $readonly = EggVariable::factory()->viewable()->create([
            'egg_id' => $egg->id,
            'env_variable' => 'PUBLIC_READONLY_OPTION',
        ]);
        $editable = EggVariable::factory()->viewable()->editable()->create([
            'egg_id' => $egg->id,
            'env_variable' => 'DISPLAY_NAME',
        ]);
        $target = ['egg_id' => $egg->id, 'nest_id' => $egg->nest_id];

        $this->actingAs($user)->postJson($this->link($server, 'settings/egg/preview'), $target)
            ->assertOk()
            ->assertJsonCount(2, 'variables')
            ->assertJsonMissing(['env_variable' => $hidden->env_variable])
            ->assertJsonMissing(['default_value' => $hidden->default_value]);

        $url = $this->link($server, 'settings/egg/apply');
        foreach ([$hidden, $readonly] as $variable) {
            $this->actingAs($user)->postJson($url, $target + [
                'environment' => [$variable->env_variable => 'Example'],
            ])->assertUnprocessable();
        }

        $this->actingAs($user)->postJson($url, $target + [
            'environment' => [$editable->env_variable => 'Example'],
        ])->assertAccepted();

        $this->mock(ReinstallServerService::class)->shouldReceive('handle')->once();
        $this->app->call([Queue::pushed(ApplyEggChangeJob::class)->sole(), 'handle']);
        $this->assertDatabaseHas('server_variables', [
            'server_id' => $server->id,
            'variable_id' => $editable->id,
            'variable_value' => 'Example',
        ]);
        $this->assertFalse(ServerVariable::query()
            ->where('server_id', $server->id)->where('variable_id', $hidden->id)->exists());
    }

    public function testOperationResponseRedactsParametersFromOlderJobs(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_STARTUP_SOFTWARE]);
        $operation = ServerOperation::create([
            'operation_id' => (string) \Illuminate\Support\Str::uuid(),
            'server_id' => $server->id,
            'user_id' => $server->owner_id,
            'type' => 'egg_change',
            'status' => ServerOperation::STATUS_COMPLETED,
            'parameters' => [
                'to_egg_id' => $server->egg_id,
                'startup_command' => 'internal startup value',
                'environment' => ['PRIVATE_OPTION' => 'private-default'],
            ],
        ]);

        $this->actingAs($user)->getJson($this->link($server, "operations/$operation->operation_id"))
            ->assertOk()
            ->assertJsonPath('parameters.to_egg_id', $server->egg_id)
            ->assertJsonMissingPath('parameters.startup_command')
            ->assertJsonMissingPath('parameters.environment');
    }

    public function testQueuedChangeRechecksRevokedPermissionsBeforeReinstalling(): void
    {
        Queue::fake();
        [$user, $server] = $this->generateTestAccount([
            Permission::ACTION_STARTUP_SOFTWARE,
            Permission::ACTION_STARTUP_COMMAND,
        ]);
        $egg = $this->createTargetEgg($server->nest_id);
        $response = $this->actingAs($user)->postJson($this->link($server, 'settings/egg/apply'), [
            'egg_id' => $egg->id,
            'nest_id' => $egg->nest_id,
            'startup_command' => 'java -jar other.jar',
        ])->assertAccepted();

        $server->subusers()->where('user_id', $user->id)->sole()->update([
            'permissions' => [Permission::ACTION_STARTUP_SOFTWARE],
        ]);
        $this->mock(ReinstallServerService::class)->shouldNotReceive('handle');

        try {
            $this->app->call([Queue::pushed(ApplyEggChangeJob::class)->sole(), 'handle']);
            $this->fail('The job accepted a revoked permission.');
        } catch (AuthorizationException) {
            $this->assertSame($server->egg_id, $server->fresh()->egg_id);
            $this->assertDatabaseHas('server_operations', [
                'operation_id' => $response->json('operation_id'),
                'status' => ServerOperation::STATUS_FAILED,
            ]);
        }
    }

    private function createTargetEgg(int $nestId): Egg
    {
        return Egg::factory()->create([
            'nest_id' => $nestId,
            'author' => 'testing@example.test',
            'docker_images' => ['Java 21' => 'example/java:21', 'Java 25' => 'example/java:25'],
            'config_stop' => 'stop',
            'config_startup' => '{}',
            'config_logs' => '{}',
            'config_files' => '{}',
        ]);
    }
}

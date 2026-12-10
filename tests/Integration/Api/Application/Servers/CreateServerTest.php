<?php

namespace Pterodactyl\Tests\Integration\Api\Application\Servers;

use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Location;
use Pterodactyl\Models\Allocation;
use Pterodactyl\Repositories\Daemon\DaemonServerRepository;
use Pterodactyl\Tests\Integration\Api\Application\ApplicationApiIntegrationTestCase;

class CreateServerTest extends ApplicationApiIntegrationTestCase
{
    public function testAnAdditionalAllocationMustBeOnThePrimaryNode(): void
    {
        $first = Node::factory()->for(Location::factory())->create();
        $second = Node::factory()->for(Location::factory())->create();
        $primary = Allocation::factory()->for($first)->create();
        $unused = Allocation::factory()->for($first)->create();
        $foreign = Allocation::factory()->for($second)->create();
        $local = Allocation::factory()->for($first)->create();
        $egg = Egg::query()->where('name', 'Bungeecord')->where('author', 'support@pterodactyl.io')->firstOrFail();

        $daemon = $this->mock(DaemonServerRepository::class);
        $daemon->expects('setServer->create')->with(false)->andReturnUndefined();

        $payload = [
            'name' => 'Allocation scope test',
            'description' => '',
            'user' => $this->getApiUser()->id,
            'egg' => $egg->id,
            'startup' => 'java server.jar',
            'docker_image' => $egg->docker_images['Java 8'],
            'environment' => ['BUNGEE_VERSION' => '123', 'SERVER_JARFILE' => 'server.jar'],
            'limits' => ['memory' => 256, 'swap' => 128, 'disk' => 100, 'io' => 500, 'cpu' => 0],
            'feature_limits' => ['allocations' => 2],
            'allocation' => ['default' => $primary->id, 'additional' => [$local->id]],
        ];

        $response = $this->postJson('/api/application/servers', $payload)->assertCreated();
        $this->assertSame($response->json('attributes.id'), $primary->refresh()->server_id);
        $this->assertSame($primary->server_id, $local->refresh()->server_id);

        $payload['allocation'] = ['default' => $unused->id, 'additional' => [$foreign->id]];
        $this->postJson('/api/application/servers', $payload)->assertUnprocessable()
            ->assertJsonPath('errors.0.meta.source_field', 'allocation.additional.0');
    }
}

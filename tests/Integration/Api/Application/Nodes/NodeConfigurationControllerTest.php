<?php

namespace Pterodactyl\Tests\Integration\Api\Application\Nodes;

use Pterodactyl\Models\Node;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Models\Location;
use Pterodactyl\Services\Acl\Api\AdminAcl;
use Pterodactyl\Tests\Integration\Api\Application\ApplicationApiIntegrationTestCase;

class NodeConfigurationControllerTest extends ApplicationApiIntegrationTestCase
{
    public function testReadOnlyKeyCanReadNodeButCannotExportConfiguration(): void
    {
        $node = Node::factory()->for(Location::factory())->create();
        $this->createNewDefaultApiKey($this->getApiUser(), ['r_nodes' => AdminAcl::READ]);

        $this->getJson("/api/application/nodes/{$node->id}")
            ->assertOk()
            ->assertJsonPath('attributes.id', $node->id)
            ->assertJsonMissingPath('attributes.daemon_token');
        $this->getJson("/api/application/nodes/{$node->id}/configuration")
            ->assertForbidden()
            ->assertJsonMissingPath('token');
    }

    public function testWriteKeyCanExportConfiguration(): void
    {
        $node = Node::factory()->for(Location::factory())->create();
        $this->createNewDefaultApiKey($this->getApiUser(), ['r_nodes' => AdminAcl::WRITE]);

        $this->getJson("/api/application/nodes/{$node->id}/configuration")
            ->assertOk()
            ->assertJsonPath('uuid', $node->uuid)
            ->assertJsonPath('token', decrypt($node->daemon_token));
    }

    public function testAutoDeploymentIssuesATemporaryWriteKey(): void
    {
        $node = Node::factory()->for(Location::factory())->create();

        $response = $this->actingAs($this->getApiUser(), 'web')
            ->postJson(route('admin.nodes.view.configuration.token', $node));
        $response->assertOk()->assertJsonPath('node', $node->id);

        $key = ApiKey::findToken($response->json('token'));
        $this->assertInstanceOf(ApiKey::class, $key);
        $this->assertSame(AdminAcl::WRITE, $key->r_nodes);
        $this->assertSame(AdminAcl::NONE, $key->r_servers);
        $this->assertTrue($key->expires_at->equalTo(now()->addMinutes(15)->startOfSecond()));
    }
}

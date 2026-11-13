<?php

namespace Pterodactyl\Tests\Integration\Api\Client;

use Pterodactyl\Models\User;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\Permission;

class ServerOrderTest extends ClientApiIntegrationTestCase
{
    public function testSavedOrderIsAppliedBeforePagination(): void
    {
        [$user, $first] = $this->generateTestAccount();
        $second = $this->createServerModel(['owner_id' => $user->id]);
        $third = $this->createServerModel(['owner_id' => $user->id]);
        $order = [$third->uuid, $first->uuid, $second->uuid];

        $this->actingAs($user)->putJson('/api/client/servers/order', ['order' => $order])->assertNoContent();
        $this->assertSame($order, $user->fresh()->server_order);

        $this->actingAs($user->fresh())->getJson('/api/client?view=summary&per_page=2')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $third->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $first->uuid)
            ->assertJsonPath('meta.pagination.total', 3);

        $this->getJson('/api/client?view=summary&per_page=2&page=2')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.attributes.uuid', $second->uuid);
    }

    public function testSubuserCanSaveAnOrderWithoutChangingTheOwnersOrder(): void
    {
        [$owner, $first] = $this->generateTestAccount();
        $second = $this->createServerModel(['owner_id' => $owner->id]);
        $subuser = User::factory()->create();

        foreach ([$first, $second] as $server) {
            Subuser::query()->create([
                'user_id' => $subuser->id,
                'server_id' => $server->id,
                'permissions' => [Permission::ACTION_WEBSOCKET_CONNECT],
            ]);
        }

        $this->actingAs($subuser)->putJson('/api/client/servers/order', [
            'order' => [$second->uuid, $first->uuid],
        ])->assertNoContent();

        $this->actingAs($subuser->fresh())->getJson('/api/client?view=summary')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $second->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $first->uuid);

        $this->actingAs($owner->fresh())->getJson('/api/client?view=summary')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $first->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $second->uuid);

        $this->assertNull($owner->fresh()->server_order);
    }

    public function testAdministratorCanOrderServersOwnedByOtherUsers(): void
    {
        $admin = User::factory()->create(['root_admin' => true]);
        $first = $this->createServerModel();
        $second = $this->createServerModel();

        $this->actingAs($admin)->putJson('/api/client/servers/order', [
            'order' => [$second->uuid, $first->uuid],
        ])->assertNoContent();

        $this->actingAs($admin->fresh())->getJson('/api/client?view=summary&type=admin-all')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $second->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $first->uuid);
    }

    public function testInaccessibleAndUnknownServersCannotBeAddedToTheOrder(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $otherServer = $this->createServerModel();
        $user->server_order = [$server->uuid];
        $user->save();

        foreach ([$otherServer->uuid, '11111111-1111-4111-8111-111111111111'] as $uuid) {
            $this->actingAs($user)->putJson('/api/client/servers/order', [
                'order' => [$server->uuid, $uuid],
            ])->assertUnprocessable();

            $this->assertSame([$server->uuid], $user->fresh()->server_order);
        }
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('invalidOrderProvider')]
    public function testInvalidOrdersLeaveTheExistingPreferenceUntouched(array $payload): void
    {
        [$user, $server] = $this->generateTestAccount();
        $user->server_order = [$server->uuid];
        $user->save();

        $this->actingAs($user)->putJson('/api/client/servers/order', $payload)->assertUnprocessable();

        $this->assertSame([$server->uuid], $user->fresh()->server_order);
    }

    public function testDuplicateServersCannotBeSaved(): void
    {
        [$user, $server] = $this->generateTestAccount();

        $this->actingAs($user)->putJson('/api/client/servers/order', [
            'order' => [$server->uuid, $server->uuid],
        ])->assertUnprocessable();

        $this->assertNull($user->fresh()->server_order);
    }

    public function testNewServersFollowSavedServersAndAnEmptyOrderRestoresTheDefault(): void
    {
        [$user, $first] = $this->generateTestAccount();
        $second = $this->createServerModel(['owner_id' => $user->id]);

        $this->actingAs($user)->putJson('/api/client/servers/order', [
            'order' => [$second->uuid, $first->uuid],
        ])->assertNoContent();

        $third = $this->createServerModel(['owner_id' => $user->id]);

        $this->actingAs($user->fresh())->getJson('/api/client?view=summary')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $second->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $first->uuid)
            ->assertJsonPath('data.2.attributes.uuid', $third->uuid);

        $this->putJson('/api/client/servers/order', ['order' => []])->assertNoContent();
        $this->assertSame([], $user->fresh()->server_order);

        $this->actingAs($user->fresh())->getJson('/api/client?view=summary')
            ->assertOk()
            ->assertJsonPath('data.0.attributes.uuid', $first->uuid)
            ->assertJsonPath('data.1.attributes.uuid', $second->uuid)
            ->assertJsonPath('data.2.attributes.uuid', $third->uuid);
    }

    public function testStalePreferencesDoNotExposeServersAfterAccessIsRemoved(): void
    {
        [$user, $first] = $this->generateTestAccount();
        $second = $this->createServerModel(['owner_id' => $user->id]);
        $third = $this->createServerModel(['owner_id' => $user->id]);

        $this->actingAs($user)->putJson('/api/client/servers/order', [
            'order' => [$second->uuid, $third->uuid, $first->uuid],
        ])->assertNoContent();

        $second->update(['owner_id' => User::factory()->create()->id]);
        $third->delete();

        $this->actingAs($user->fresh())->getJson('/api/client?view=summary')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.attributes.uuid', $first->uuid);
    }

    public static function invalidOrderProvider(): array
    {
        return [
            'missing' => [[]],
            'null' => [['order' => null]],
            'string' => [['order' => 'not-an-array']],
            'malformed uuid' => [['order' => ['not-a-uuid']]],
            'associative array' => [['order' => ['server' => '11111111-1111-4111-8111-111111111111']]],
            'too many servers' => [['order' => array_fill(0, 10001, '11111111-1111-4111-8111-111111111111')]],
        ];
    }
}

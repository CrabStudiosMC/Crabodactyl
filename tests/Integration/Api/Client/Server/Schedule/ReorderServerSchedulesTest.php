<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Schedule;

use Illuminate\Http\Response;
use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\Permission;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class ReorderServerSchedulesTest extends ClientApiIntegrationTestCase
{
    /**
     * Cleanup after tests run.
     */
    protected function tearDown(): void
    {
        Schedule::query()->forceDelete();

        parent::tearDown();
    }

    /**
     * Test that the schedules for a server can be reordered.
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('permissionsDataProvider')]
    public function testSchedulesCanBeReordered(array $permissions)
    {
        [$user, $server] = $this->generateTestAccount($permissions);

        $first = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 0]);
        $second = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 1]);
        $third = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 2]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/$server->uuid/schedules/reorder", [
                'order' => [$third->id, $first->id, $second->id],
            ])
            ->assertStatus(Response::HTTP_NO_CONTENT);

        $this->assertDatabaseHas('schedules', ['id' => $third->id, 'sort_order' => 0]);
        $this->assertDatabaseHas('schedules', ['id' => $first->id, 'sort_order' => 1]);
        $this->assertDatabaseHas('schedules', ['id' => $second->id, 'sort_order' => 2]);
    }

    /**
     * Test that the reordered schedules are returned in their new order from the index endpoint.
     */
    public function testReorderedSchedulesAreReturnedInOrder()
    {
        [$user, $server] = $this->generateTestAccount();

        $first = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 0]);
        $second = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 1]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/$server->uuid/schedules/reorder", [
                'order' => [$second->id, $first->id],
            ])
            ->assertStatus(Response::HTTP_NO_CONTENT);

        $response = $this->actingAs($user)
            ->getJson("/api/client/servers/$server->uuid/schedules")
            ->assertOk();

        $response->assertJsonPath('data.0.attributes.id', $second->id);
        $response->assertJsonPath('data.1.attributes.id', $first->id);
    }

    /**
     * Test that a schedule belonging to another server is not affected by a reorder request.
     */
    public function testScheduleBelongingToAnotherServerIsNotReordered()
    {
        [$user, $server] = $this->generateTestAccount();
        $server2 = $this->createServerModel(['owner_id' => $user->id]);

        $schedule = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 5]);
        $foreign = Schedule::factory()->create(['server_id' => $server2->id, 'sort_order' => 5]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/$server->uuid/schedules/reorder", [
                'order' => [$foreign->id, $schedule->id],
            ])
            ->assertStatus(Response::HTTP_NO_CONTENT);

        // The foreign schedule should be untouched while the owned schedule is updated.
        $this->assertDatabaseHas('schedules', ['id' => $foreign->id, 'sort_order' => 5]);
        $this->assertDatabaseHas('schedules', ['id' => $schedule->id, 'sort_order' => 1]);
    }

    /**
     * Test that a validation error is returned when the order payload is missing.
     */
    public function testValidationErrorIsReturnedWithoutOrder()
    {
        [$user, $server] = $this->generateTestAccount();

        $this->actingAs($user)
            ->postJson("/api/client/servers/$server->uuid/schedules/reorder", [])
            ->assertStatus(Response::HTTP_UNPROCESSABLE_ENTITY);
    }

    /**
     * Test that a subuser without the update permission cannot reorder schedules.
     */
    public function testErrorIsReturnedIfSubuserDoesNotHaveRequiredPermissions()
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_SCHEDULE_READ]);

        $schedule = Schedule::factory()->create(['server_id' => $server->id, 'sort_order' => 0]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/$server->uuid/schedules/reorder", [
                'order' => [$schedule->id],
            ])
            ->assertStatus(Response::HTTP_FORBIDDEN);
    }

    public static function permissionsDataProvider(): array
    {
        return [[[]], [[Permission::ACTION_SCHEDULE_UPDATE]]];
    }
}

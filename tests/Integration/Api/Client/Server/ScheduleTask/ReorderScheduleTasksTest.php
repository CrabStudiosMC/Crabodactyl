<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Integration\Api\Client\Server\ScheduleTask;

use Pterodactyl\Models\Task;
use Illuminate\Http\Response;
use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\Permission;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class ReorderScheduleTasksTest extends ClientApiIntegrationTestCase
{
    /**
     * Cleanup after tests run.
     */
    protected function tearDown(): void
    {
        Task::query()->forceDelete();
        Schedule::query()->forceDelete();

        parent::tearDown();
    }

    /**
     * Test that the tasks within a schedule can be reordered.
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('permissionsDataProvider')]
    public function testTasksCanBeReordered(array $permissions)
    {
        [$user, $server] = $this->generateTestAccount($permissions);

        $schedule = Schedule::factory()->create(['server_id' => $server->id]);
        $first = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 1]);
        $second = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 2]);
        $third = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 3]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/elytra/$server->uuid/schedules/$schedule->id/tasks/reorder", [
                'order' => [$third->id, $first->id, $second->id],
            ])
            ->assertStatus(Response::HTTP_NO_CONTENT);

        $this->assertDatabaseHas('tasks', ['id' => $third->id, 'sequence_id' => 1]);
        $this->assertDatabaseHas('tasks', ['id' => $first->id, 'sequence_id' => 2]);
        $this->assertDatabaseHas('tasks', ['id' => $second->id, 'sequence_id' => 3]);
    }

    /**
     * Test that an error is returned when the submitted order does not include every task on
     * the schedule, and that the existing ordering is left untouched.
     */
    public function testErrorIsReturnedWhenOrderIsIncomplete()
    {
        [$user, $server] = $this->generateTestAccount();

        $schedule = Schedule::factory()->create(['server_id' => $server->id]);
        $first = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 1]);
        $second = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 2]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/elytra/$server->uuid/schedules/$schedule->id/tasks/reorder", [
                'order' => [$second->id],
            ])
            ->assertStatus(Response::HTTP_BAD_REQUEST);

        $this->assertDatabaseHas('tasks', ['id' => $first->id, 'sequence_id' => 1]);
        $this->assertDatabaseHas('tasks', ['id' => $second->id, 'sequence_id' => 2]);
    }

    /**
     * Test that a validation error is returned when the order payload is missing.
     */
    public function testValidationErrorIsReturnedWithoutOrder()
    {
        [$user, $server] = $this->generateTestAccount();

        $schedule = Schedule::factory()->create(['server_id' => $server->id]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/elytra/$server->uuid/schedules/$schedule->id/tasks/reorder", [])
            ->assertStatus(Response::HTTP_UNPROCESSABLE_ENTITY);
    }

    /**
     * Test that a schedule belonging to another server cannot have its tasks reordered.
     */
    public function testScheduleNotBelongingToServerReturnsError()
    {
        [$user, $server] = $this->generateTestAccount();
        $server2 = $this->createServerModel(['owner_id' => $user->id]);

        $schedule = Schedule::factory()->create(['server_id' => $server2->id]);
        $task = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 1]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/elytra/$server->uuid/schedules/$schedule->id/tasks/reorder", [
                'order' => [$task->id],
            ])
            ->assertStatus(Response::HTTP_NOT_FOUND);
    }

    /**
     * Test that a subuser without the update permission cannot reorder tasks.
     */
    public function testErrorIsReturnedIfSubuserDoesNotHaveRequiredPermissions()
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_SCHEDULE_READ]);

        $schedule = Schedule::factory()->create(['server_id' => $server->id]);
        $task = Task::factory()->create(['schedule_id' => $schedule->id, 'sequence_id' => 1]);

        $this->actingAs($user)
            ->postJson("/api/client/servers/elytra/$server->uuid/schedules/$schedule->id/tasks/reorder", [
                'order' => [$task->id],
            ])
            ->assertStatus(Response::HTTP_FORBIDDEN);
    }

    public static function permissionsDataProvider(): array
    {
        return [[[]], [[Permission::ACTION_SCHEDULE_UPDATE]]];
    }
}

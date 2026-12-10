<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Integration\Jobs\Schedule;

use Carbon\Carbon;
use Carbon\CarbonImmutable;
use GuzzleHttp\Psr7\Request;
use Pterodactyl\Models\Task;
use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\Permission;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Models\ServerTransfer;
use Illuminate\Support\Facades\Bus;
use Pterodactyl\Jobs\Schedule\RunTaskJob;
use GuzzleHttp\Exception\BadResponseException;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Repositories\Daemon\DaemonPowerRepository;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

class RunTaskJobTest extends IntegrationTestCase
{
    /**
     * An inactive job should not be run by the system.
     */
    public function testInactiveJobIsNotRun()
    {
        $server = $this->createServerModel();

        /** @var Schedule $schedule */
        $schedule = Schedule::factory()->create([
            'server_id' => $server->id,
            'last_run_at' => null,
            'is_active' => false,
        ]);
        /** @var Task $task */
        $task = Task::factory()->create(['schedule_id' => $schedule->id, 'is_queued' => true]);

        $run = $this->createScheduleRun($schedule);
        $job = new RunTaskJob($task, $run->id);

        Bus::dispatchSync($job);

        $task->refresh();
        $schedule->refresh();
        $run->refresh();

        $this->assertFalse($task->is_queued);
        $this->assertFalse($schedule->is_active);
        $this->assertSame(ScheduleRun::STATUS_SUCCESS, $run->status);
        $this->assertTrue(CarbonImmutable::now()->isSameAs(\DateTimeInterface::ATOM, $schedule->last_run_at));
    }

    public function testJobWithInvalidActionThrowsException()
    {
        $server = $this->createServerModel();

        /** @var Schedule $schedule */
        $schedule = Schedule::factory()->create(['server_id' => $server->id]);
        /** @var Task $task */
        $task = Task::factory()->create(['schedule_id' => $schedule->id, 'action' => 'foobar']);

        $run = $this->createScheduleRun($schedule);
        $job = new RunTaskJob($task, $run->id);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Invalid task action provided: foobar');
        Bus::dispatchSync($job);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('isManualRunDataProvider')]
    public function testJobIsExecuted(bool $isManualRun)
    {
        $server = $this->createServerModel();

        /** @var Schedule $schedule */
        $schedule = Schedule::factory()->create([
            'server_id' => $server->id,
            'is_active' => !$isManualRun,
            'last_run_at' => null,
        ]);
        /** @var Task $task */
        $task = Task::factory()->create([
            'schedule_id' => $schedule->id,
            'action' => Task::ACTION_POWER,
            'payload' => 'start',
            'is_queued' => true,
            'continue_on_failure' => false,
        ]);

        $mock = \Mockery::mock(DaemonPowerRepository::class);
        $this->instance(DaemonPowerRepository::class, $mock);

        $mock->expects('setServer')->with(\Mockery::on(function ($value) use ($server) {
            return $value instanceof Server && $value->id === $server->id;
        }))->andReturnSelf();
        $mock->expects('send')->with('start')->andReturn(new Response());

        $run = $this->createScheduleRun($schedule);
        Bus::dispatchSync(new RunTaskJob($task, $run->id, $isManualRun, $isManualRun ? $server->owner_id : null));

        $task->refresh();
        $schedule->refresh();
        $run->refresh();

        $this->assertFalse($task->is_queued);
        $this->assertSame(ScheduleRun::STATUS_SUCCESS, $run->status);
        $this->assertTrue(CarbonImmutable::now()->isSameAs(\DateTimeInterface::ATOM, $schedule->last_run_at));
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('isManualRunDataProvider')]
    public function testExceptionDuringRunIsHandledCorrectly(bool $continueOnFailure)
    {
        $server = $this->createServerModel();

        /** @var Schedule $schedule */
        $schedule = Schedule::factory()->create(['server_id' => $server->id]);
        /** @var Task $task */
        $task = Task::factory()->create([
            'schedule_id' => $schedule->id,
            'action' => Task::ACTION_POWER,
            'payload' => 'start',
            'continue_on_failure' => $continueOnFailure,
        ]);

        $mock = \Mockery::mock(DaemonPowerRepository::class);
        $this->instance(DaemonPowerRepository::class, $mock);

        $mock->expects('setServer->send')->andThrow(
            new DaemonConnectionException(new BadResponseException('Bad request', new Request('GET', '/test'), new Response()))
        );

        if (!$continueOnFailure) {
            $this->expectException(DaemonConnectionException::class);
        }

        $run = $this->createScheduleRun($schedule);
        Bus::dispatchSync(new RunTaskJob($task, $run->id));

        if ($continueOnFailure) {
            $task->refresh();
            $schedule->refresh();
            $run->refresh();

            $this->assertFalse($task->is_queued);
            $this->assertSame(ScheduleRun::STATUS_SUCCESS, $run->status);
            $this->assertTrue(CarbonImmutable::now()->isSameAs(\DateTimeInterface::ATOM, $schedule->last_run_at));
        }
    }

    /**
     * Test that a schedule is not executed if the server is suspended.
     *
     * @see https://github.com/pterodactyl/panel/issues/4008
     */
    public function testTaskIsNotRunIfServerIsSuspended()
    {
        $server = $this->createServerModel([
            'status' => Server::STATUS_SUSPENDED,
        ]);

        $schedule = Schedule::factory()->for($server)->create([
            'last_run_at' => Carbon::now()->subHour(),
        ]);

        $task = Task::factory()->for($schedule)->create([
            'action' => Task::ACTION_POWER,
            'payload' => 'start',
        ]);

        $run = $this->createScheduleRun($schedule);
        Bus::dispatchSync(new RunTaskJob($task, $run->id));

        $task->refresh();
        $schedule->refresh();
        $run->refresh();

        $this->assertFalse($task->is_queued);
        $this->assertSame(ScheduleRun::STATUS_FAILED, $run->status);
        $this->assertTrue(Carbon::now()->isSameAs(\DateTimeInterface::ATOM, $schedule->last_run_at));
    }

    public static function isManualRunDataProvider(): array
    {
        return [[true], [false]];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('isManualRunDataProvider')]
    public function testTaskPermissionsAreRecheckedWhenTheJobRuns(bool $isManualRun): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_SCHEDULE_UPDATE, Permission::ACTION_CONTROL_START]);
        $schedule = Schedule::factory()->for($server)->create();
        $task = Task::factory()->for($schedule)->create([
            'action' => Task::ACTION_POWER,
            'payload' => 'start',
            'is_queued' => true,
            'delegated_actor_id' => $isManualRun ? null : $user->id,
        ]);
        $run = $this->createScheduleRun($schedule);
        $job = new RunTaskJob($task, $run->id, $isManualRun, $isManualRun ? $user->id : null);

        $server->subusers()->where('user_id', $user->id)->firstOrFail()->update([
            'permissions' => [Permission::ACTION_SCHEDULE_UPDATE],
        ]);

        $this->mock(DaemonPowerRepository::class)->shouldNotReceive('setServer');
        Bus::dispatchSync($job);

        $this->assertFalse($task->refresh()->is_queued);
        $this->assertSame(ScheduleRun::STATUS_FAILED, $run->refresh()->status);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('blockedStateDataProvider')]
    public function testLateMaintenanceOrTransferBlocksQueuedWork(string $state): void
    {
        $server = $this->createServerModel();
        $schedule = Schedule::factory()->for($server)->create();
        $task = Task::factory()->for($schedule)->create(['action' => Task::ACTION_POWER, 'payload' => 'start', 'is_queued' => true]);
        $run = $this->createScheduleRun($schedule);
        $job = new RunTaskJob($task, $run->id);

        if ($state === 'maintenance') {
            $server->node->update(['maintenance_mode' => true]);
        } else {
            ServerTransfer::create([
                'server_id' => $server->id,
                'old_node' => $server->node_id,
                'new_node' => $server->node_id,
                'old_allocation' => $server->allocation_id,
                'new_allocation' => $server->allocation_id,
                'successful' => null,
            ]);
        }

        $this->mock(DaemonPowerRepository::class)->shouldNotReceive('setServer');
        Bus::dispatchSync($job);

        $this->assertFalse($task->refresh()->is_queued);
        $this->assertSame(ScheduleRun::STATUS_FAILED, $run->refresh()->status);
    }

    public static function blockedStateDataProvider(): array
    {
        return [['maintenance'], ['transfer']];
    }

    private function createScheduleRun(Schedule $schedule): ScheduleRun
    {
        return ScheduleRun::create([
            'schedule_id' => $schedule->id,
            'status' => ScheduleRun::STATUS_RUNNING,
            'trigger' => ScheduleRun::TRIGGER_CRON,
            'started_at' => CarbonImmutable::now(),
        ]);
    }
}

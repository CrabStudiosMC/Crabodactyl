<?php

namespace Pterodactyl\Tests\Integration\Services\Schedules;

use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Services\Schedules\ScheduleRunService;

class ScheduleRunServiceTest extends IntegrationTestCase
{
    private ScheduleRunService $service;

    public function setUp(): void
    {
        parent::setUp();
        $this->service = $this->app->make(ScheduleRunService::class);
    }

    private function newSchedule(): Schedule
    {
        $server = $this->createServerModel();

        return Schedule::factory()->create(['server_id' => $server->id]);
    }

    public function test_start_run_creates_running_row(): void
    {
        $schedule = $this->newSchedule();

        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);

        $this->assertNotNull($run);
        $this->assertSame(ScheduleRun::STATUS_RUNNING, $run->status);
        $this->assertSame(ScheduleRun::TRIGGER_MANUAL, $run->trigger);
        $this->assertNotNull($run->started_at);
        $this->assertNull($run->finished_at);
    }

    public function test_start_run_rejects_concurrent_manual_trigger(): void
    {
        $schedule = $this->newSchedule();
        $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);

        $this->expectException(DisplayException::class);
        $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);
    }

    public function test_start_run_returns_null_on_concurrent_cron_trigger(): void
    {
        $schedule = $this->newSchedule();
        $this->service->startRun($schedule, ScheduleRun::TRIGGER_CRON);

        $second = $this->service->startRun($schedule, ScheduleRun::TRIGGER_CRON);

        $this->assertNull($second);
        $this->assertSame(1, ScheduleRun::query()->where('schedule_id', $schedule->id)->count());
    }

    public function test_mark_failed_sets_terminal_state(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);

        $this->service->markFailed($run, 'something broke');

        $run->refresh();
        $this->assertSame(ScheduleRun::STATUS_FAILED, $run->status);
        $this->assertSame('something broke', $run->error_message);
        $this->assertNotNull($run->finished_at);
    }

    public function test_mark_failed_is_idempotent_after_terminal(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);
        $this->service->markFailed($run, 'first');
        $run->refresh();
        $finishedAt = $run->finished_at;

        $this->service->markFailed($run, 'second');

        $run->refresh();
        $this->assertSame('first', $run->error_message);
        $this->assertEquals($finishedAt, $run->finished_at);
    }

    public function test_finalize_if_ready_succeeds_when_no_pending_async_work(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);

        $this->service->finalizeIfReady($run->id);

        $run->refresh();
        $this->assertSame(ScheduleRun::STATUS_SUCCESS, $run->status);
        $this->assertNotNull($run->finished_at);
    }

    public function test_finalize_if_ready_leaves_run_running_when_async_pending(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_MANUAL);

        \Pterodactyl\Models\ElytraJob::create([
            'server_id' => $schedule->server_id,
            'user_id' => $schedule->server->user_id ?? 1,
            'job_type' => 'backup_create',
            'job_data' => ['schedule_run_id' => $run->id],
            'status' => \Pterodactyl\Models\ElytraJob::STATUS_SUBMITTED,
            'progress' => 0,
        ]);

        $this->service->finalizeIfReady($run->id);

        $run->refresh();
        $this->assertSame(ScheduleRun::STATUS_RUNNING, $run->status);
        $this->assertNull($run->finished_at);
    }

    public function test_reap_stale_flips_old_running_runs_to_failed(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_CRON);
        $run->update(['started_at' => now()->subMinutes(120)]);

        $count = $this->service->reapStale();

        $this->assertSame(1, $count);
        $run->refresh();
        $this->assertSame(ScheduleRun::STATUS_FAILED, $run->status);
        $this->assertStringContainsString('timed out', $run->error_message);
    }

    public function test_prune_old_deletes_terminal_runs_past_retention(): void
    {
        $schedule = $this->newSchedule();
        $run = $this->service->startRun($schedule, ScheduleRun::TRIGGER_CRON);
        $this->service->markFailed($run, 'old');
        $run->update(['started_at' => now()->subDays(45), 'finished_at' => now()->subDays(45)]);

        $count = $this->service->pruneOld();

        $this->assertSame(1, $count);
        $this->assertNull(ScheduleRun::find($run->id));
    }
}

<?php

namespace Pterodactyl\Tests\Integration\Console\Commands\Schedule;

use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class ReapScheduleRunsCommandTest extends IntegrationTestCase
{
    public function test_command_reaps_stale_runs_and_prunes_old_rows(): void
    {
        $schedule = Schedule::factory()->create(['server_id' => $this->createServerModel()->id]);

        $stale = ScheduleRun::create([
            'schedule_id' => $schedule->id,
            'status' => ScheduleRun::STATUS_RUNNING,
            'trigger' => ScheduleRun::TRIGGER_CRON,
            'started_at' => now()->subHours(2),
        ]);

        $old = ScheduleRun::create([
            'schedule_id' => $schedule->id,
            'status' => ScheduleRun::STATUS_SUCCESS,
            'trigger' => ScheduleRun::TRIGGER_CRON,
            'started_at' => now()->subDays(45),
            'finished_at' => now()->subDays(45),
        ]);

        $this->artisan('p:schedule:reap-runs')->assertSuccessful();

        $stale->refresh();
        $this->assertSame(ScheduleRun::STATUS_FAILED, $stale->status);
        $this->assertStringContainsString('timed out', $stale->error_message);

        $this->assertNull(ScheduleRun::find($old->id));
    }
}

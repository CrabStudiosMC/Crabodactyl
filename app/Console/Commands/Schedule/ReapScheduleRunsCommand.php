<?php

namespace Pterodactyl\Console\Commands\Schedule;

use Illuminate\Console\Command;
use Pterodactyl\Services\Schedules\ScheduleRunService;

class ReapScheduleRunsCommand extends Command
{
    protected $signature = 'p:schedule:reap-runs';

    protected $description = 'Mark stuck schedule runs as failed and prune old history rows.';

    public function handle(ScheduleRunService $runService): int
    {
        $reaped = $runService->reapStale();
        $pruned = $runService->pruneOld();

        $this->line(sprintf('Reaped %d stale run(s); pruned %d old row(s).', $reaped, $pruned));

        return 0;
    }
}

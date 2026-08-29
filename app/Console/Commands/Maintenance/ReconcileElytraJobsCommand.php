<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Illuminate\Console\Command;
use Pterodactyl\Services\Elytra\ElytraJobService;

class ReconcileElytraJobsCommand extends Command
{
    protected $signature = 'p:maintenance:reconcile-elytra-jobs {--limit=100 : Maximum jobs to attempt per run}';

    protected $description = 'Retry Elytra job submissions whose acknowledgement was lost or timed out.';

    public function handle(ElytraJobService $jobService): int
    {
        $limit = max(1, min(1000, (int) $this->option('limit')));
        $attempted = $jobService->reconcilePendingJobs($limit);

        $this->line(sprintf('Attempted reconciliation for %d Elytra job(s).', $attempted));

        return self::SUCCESS;
    }
}

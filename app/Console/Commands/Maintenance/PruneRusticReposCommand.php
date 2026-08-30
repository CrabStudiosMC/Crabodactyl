<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\Server;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Services\Elytra\ElytraJobService;

class PruneRusticReposCommand extends Command
{
    protected $signature = 'p:maintenance:prune-rustic-repos {--overhead-percent=10 : Deprecated compatibility option; ignored} {--dry-run : Log targets but do not submit jobs}';

    protected $description = 'Submits a backup_prune job for repositories with successful deletions since their last prune.';

    public function __construct(private ElytraJobService $elytraJobService)
    {
        parent::__construct();
    }

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $now = CarbonImmutable::now();

        $candidates = Server::query()
            ->whereHas('backupRepositoryStates', fn ($query) => $query->where(function ($query) use ($now) {
                $query->whereColumn('prune_generation', '>', 'pruned_generation')
                    ->orWhere('follow_up_prune_due_at', '<=', $now);
            }))
            ->with(['user', 'backupRepositoryStates'])
            ->cursor();

        $submitted = 0;
        $skipped = 0;

        foreach ($candidates as $server) {
            $repoSize = (int) $server->repository_backup_bytes;

            $adapters = $this->resolveAdapters($server, $now);
            if ($adapters === []) {
                ++$skipped;
                continue;
            }

            if ($dryRun) {
                foreach ($adapters as $adapter) {
                    $this->line(sprintf(
                        'would prune server=%s adapter=%s repo=%sMB',
                        $server->uuid,
                        $adapter,
                        round($repoSize / 1024 / 1024, 1),
                    ));
                }
                continue;
            }

            $user = $server->user;
            if (!$user) {
                $this->warn("server {$server->uuid} has no owner user; skipping prune");
                ++$skipped;
                continue;
            }

            foreach ($adapters as $adapter) {
                try {
                    $this->elytraJobService->submitJob(
                        $server,
                        'backup_prune',
                        [
                            'operation' => 'prune',
                            'adapter' => $adapter,
                        ],
                        $user
                    );
                    ++$submitted;

                    Log::info('Scheduled rustic prune submitted', [
                        'server_uuid' => $server->uuid,
                        'adapter' => $adapter,
                        'prune_generation' => $server->backupRepositoryStates
                            ->firstWhere('adapter', $adapter)?->prune_generation,
                    ]);
                } catch (\Throwable $e) {
                    $this->warn("failed to submit prune for {$server->uuid} ({$adapter}): {$e->getMessage()}");
                    Log::warning('Failed to submit scheduled rustic prune', [
                        'server_uuid' => $server->uuid,
                        'adapter' => $adapter,
                        'error' => $e->getMessage(),
                    ]);
                }
            }
        }

        $this->info("Prune scan complete: submitted={$submitted}, skipped={$skipped}");

        return self::SUCCESS;
    }

    private function resolveAdapters(Server $server, CarbonImmutable $now): array
    {
        $maintenanceAdapters = $server->backupRepositoryStates
            ->filter(fn ($state) => $state->prune_generation > $state->pruned_generation
                || ($state->follow_up_prune_due_at !== null && $state->follow_up_prune_due_at->lessThanOrEqualTo($now)))
            ->pluck('adapter')
            ->unique()
            ->values()
            ->all();
        $nodeDisk = $server->node->backupDisk ?? null;
        if (in_array($nodeDisk, $maintenanceAdapters, true)) {
            $maintenanceAdapters = array_values(array_diff($maintenanceAdapters, [$nodeDisk]));
            array_unshift($maintenanceAdapters, $nodeDisk);
        }

        return $maintenanceAdapters;
    }
}

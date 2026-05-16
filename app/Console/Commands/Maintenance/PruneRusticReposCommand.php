<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Elytra\ElytraJobService;

class PruneRusticReposCommand extends Command
{
    protected $signature = 'p:maintenance:prune-rustic-repos {--overhead-percent=10 : Minimum overhead percentage to trigger a prune} {--dry-run : Log targets but do not submit jobs}';

    protected $description = 'Submits a backup_prune job for any server whose rustic repository has grown materially larger than its live snapshot total.';

    public function __construct(private ElytraJobService $elytraJobService)
    {
        parent::__construct();
    }

    public function handle(): int
    {
        $threshold = (float) $this->option('overhead-percent');
        if ($threshold < 0) {
            $this->error('overhead-percent must be >= 0');
            return self::FAILURE;
        }

        $dryRun = (bool) $this->option('dry-run');

        $candidates = Server::query()
            ->where('repository_backup_bytes', '>', 0)
            ->with('user')
            ->cursor();

        $submitted = 0;
        $skipped = 0;

        foreach ($candidates as $server) {
            $rusticSum = (int) $server->backups()
                ->where('is_successful', true)
                ->whereIn('disk', [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3])
                ->sum('bytes');

            $repoSize = (int) $server->repository_backup_bytes;
            $overhead = max(0, $repoSize - $rusticSum);

            if ($rusticSum > 0) {
                $overheadPercent = ($overhead / $rusticSum) * 100;
            } else {
                $overheadPercent = $repoSize > 0 ? 100.0 : 0.0;
            }

            if ($overheadPercent < $threshold) {
                $skipped++;
                continue;
            }

            $adapter = $this->resolveAdapter($server);
            if (!$adapter) {
                $skipped++;
                continue;
            }

            if ($dryRun) {
                $this->line(sprintf(
                    'would prune server=%s adapter=%s repo=%sMB sum=%sMB overhead=%.1f%%',
                    $server->uuid,
                    $adapter,
                    round($repoSize / 1024 / 1024, 1),
                    round($rusticSum / 1024 / 1024, 1),
                    $overheadPercent,
                ));
                continue;
            }

            $user = $server->user;
            if (!$user) {
                $this->warn("server {$server->uuid} has no owner user; skipping prune");
                $skipped++;
                continue;
            }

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
                $submitted++;

                Log::info('Scheduled rustic prune submitted', [
                    'server_uuid' => $server->uuid,
                    'adapter' => $adapter,
                    'overhead_percent' => round($overheadPercent, 1),
                ]);
            } catch (\Throwable $e) {
                $this->warn("failed to submit prune for {$server->uuid}: {$e->getMessage()}");
                Log::warning('Failed to submit scheduled rustic prune', [
                    'server_uuid' => $server->uuid,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        $this->info("Prune scan complete: submitted={$submitted}, skipped={$skipped}");
        return self::SUCCESS;
    }

    private function resolveAdapter(Server $server): ?string
    {
        $disks = $server->backups()
            ->whereIn('disk', [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3])
            ->pluck('disk')
            ->unique()
            ->values();

        if ($disks->count() === 1) {
            return $disks->first();
        }

        $nodeDisk = $server->node->backupDisk ?? null;
        if (in_array($nodeDisk, [Backup::ADAPTER_RUSTIC_LOCAL, Backup::ADAPTER_RUSTIC_S3], true)) {
            return $nodeDisk;
        }

        return $disks->first();
    }
}

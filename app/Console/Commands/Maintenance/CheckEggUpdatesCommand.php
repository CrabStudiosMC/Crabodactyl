<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Pterodactyl\Models\Egg;
use Illuminate\Console\Command;
use Pterodactyl\Services\Eggs\EggUpstreamService;

class CheckEggUpdatesCommand extends Command
{
    protected $signature = 'p:maintenance:check-egg-updates';

    protected $description = 'Check eggs with an update URL for upstream differences without applying them.';

    public function handle(EggUpstreamService $service): int
    {
        $failed = false;
        foreach (Egg::query()->where('update_url', '!=', '')->lazyById() as $egg) {
            $state = $service->check($egg);
            if ($state?->error) {
                $this->warn("Egg #{$egg->id} — {$state->error}");
                $failed = true;
            } elseif ($state) {
                $this->info("Egg #{$egg->id} — {$state->differences} differences");
            }
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}

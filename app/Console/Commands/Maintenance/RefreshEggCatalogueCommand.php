<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Illuminate\Console\Command;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Services\Eggs\EggCatalogue;

class RefreshEggCatalogueCommand extends Command
{
    protected $signature = 'p:maintenance:refresh-egg-catalogue';

    protected $description = 'Refresh the Pelican egg catalogue without importing eggs.';

    public function handle(EggCatalogue $catalogue): int
    {
        try {
            $count = count($catalogue->refresh());
        } catch (ValidationException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }

        $this->info("Cached {$count} eggs from the Pelican catalogue.");

        return self::SUCCESS;
    }
}

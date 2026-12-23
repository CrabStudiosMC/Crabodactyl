<?php

namespace Pterodactyl\Console\Commands;

use Illuminate\Console\Command;
use Pterodactyl\Services\Setup\FirstRun;

class SetupKeyCommand extends Command
{
    protected $signature = 'p:setup:key';

    protected $description = 'Issue a new one-time key for the first administrator';

    public function handle(): int
    {
        $key = FirstRun::issueKey();
        if ($key === null) {
            $this->error('This panel has already been set up.');

            return self::FAILURE;
        }

        $this->info('Enter this key on the setup page within 30 minutes. Issuing another key invalidates this one.');
        $this->line($key);

        return self::SUCCESS;
    }
}

<?php

namespace Pterodactyl\Console\Commands\Maintenance;

use Illuminate\Console\Command;
use Illuminate\Database\QueryException;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Models\Database;
use Pterodactyl\Models\DatabaseHost;
use Pterodactyl\Services\Databases\DatabaseManagementService;

class RepairDatabaseGrantsCommand extends Command
{
    protected $signature = 'p:maintenance:repair-database-grants';

    protected $description = 'Replace legacy wildcard grants for panel-managed MySQL and MariaDB databases.';

    public function handle(DatabaseManagementService $databases): int
    {
        $repaired = 0;
        $failed = 0;

        foreach (Database::query()->whereRelation('host', 'driver', DatabaseHost::DRIVER_MYSQL)->lazyById() as $database) {
            try {
                if ($databases->repairGrant($database->id)) {
                    ++$repaired;
                }
            } catch (\Exception $exception) {
                ++$failed;
                $reason = match (true) {
                    $exception instanceof DisplayException => $exception->getMessage(),
                    $exception instanceof QueryException => 'SQLSTATE ' . $exception->getCode(),
                    default => 'Could not connect to or update the database host.',
                };
                $this->error("Database {$database->id} on host {$database->database_host_id}: {$reason}");
            }
        }

        $this->info("Repaired {$repaired} grant(s). {$failed} database(s) require attention.");

        return $failed === 0 ? self::SUCCESS : self::FAILURE;
    }
}

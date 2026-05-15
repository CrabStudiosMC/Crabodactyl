<?php

namespace Pterodactyl\Extensions\Databases;

use Illuminate\Database\DatabaseManager;
use Pterodactyl\Models\DatabaseHost;
use Pterodactyl\Extensions\DynamicDatabaseConnection;
use Pterodactyl\Contracts\Databases\DatabaseDriverContract;

class DatabaseDriverFactory
{
    public const DYNAMIC_CONNECTION = 'dynamic';

    public function __construct(
        private DynamicDatabaseConnection $dynamic,
        private DatabaseManager $databaseManager,
    ) {}

    /**
     * Configure the runtime "dynamic" connection for the given host and return
     * a driver bound to it. Subsequent calls overwrite the connection, which
     * matches how the legacy DatabaseRepository used it.
     */
    public function forHost(DatabaseHost $host, string $connectionName = self::DYNAMIC_CONNECTION): DatabaseDriverContract
    {
        $this->dynamic->set($connectionName, $host);

        // Drop any cached PDO instance bound to the prior config so the new
        // host/driver settings actually take effect.
        $this->databaseManager->purge($connectionName);

        $connection = $this->databaseManager->connection($connectionName);

        return match ($host->driver) {
            DatabaseHost::DRIVER_PGSQL => new PostgresDriver($connection),
            default => new MysqlDriver($connection),
        };
    }

    public static function defaultPortFor(string $driver): int
    {
        return match ($driver) {
            DatabaseHost::DRIVER_PGSQL => 5432,
            default => 3306,
        };
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Databases;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\Database;
use Pterodactyl\Helpers\Utilities;
use Pterodactyl\Extensions\Databases\MysqlDriver;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Contracts\Encryption\Encrypter;
use Pterodactyl\Extensions\Databases\DatabaseDriverFactory;
use Pterodactyl\Exceptions\Repository\DuplicateDatabaseNameException;
use Pterodactyl\Exceptions\Service\Database\TooManyDatabasesException;
use Pterodactyl\Exceptions\Service\Database\DatabaseClientFeatureNotEnabledException;

class DatabaseManagementService
{
    /**
     * The regex used to validate that the database name passed through to the function is
     * in the expected format.
     *
     * @see \Pterodactyl\Services\Databases\DatabaseManagementService::generateUniqueDatabaseName()
     */
    private const MATCH_NAME_REGEX = '/^(s[\d]+_)(.*)$/';

    /**
     * Determines if the service should validate the user's ability to create an additional
     * database for this server. In almost all cases this should be true, but to keep things
     * flexible you can also set it to false and create more databases than the server is
     * allocated.
     */
    protected bool $validateDatabaseLimit = true;

    public function __construct(
        protected ConnectionInterface $connection,
        protected DatabaseDriverFactory $drivers,
        protected Encrypter $encrypter,
    ) {}

    /**
     * Generates a unique database name for the given server. This name should be passed through when
     * calling this handle function for this service, otherwise the database will be created with
     * whatever name is provided.
     */
    public static function generateUniqueDatabaseName(string $name, int $serverId): string
    {
        // Max of 48 characters, including the s123_ that we append to the front.
        return sprintf('s%d_%s', $serverId, substr($name, 0, 48 - strlen("s{$serverId}_")));
    }

    /**
     * Set whether this class should validate that the server has enough slots
     * left before creating the new database.
     */
    public function setValidateDatabaseLimit(bool $validate): self
    {
        $this->validateDatabaseLimit = $validate;

        return $this;
    }

    /**
     * Create a new database that is linked to a specific host.
     *
     * @throws \Throwable
     * @throws TooManyDatabasesException
     * @throws DatabaseClientFeatureNotEnabledException
     */
    public function create(Server $server, array $data): Database
    {
        if (!config('pterodactyl.client_features.databases.enabled')) {
            throw new DatabaseClientFeatureNotEnabledException();
        }

        $database = null;
        $provisioningStarted = false;

        try {
            return $this->connection->transaction(function () use ($server, $data, &$database, &$provisioningStarted) {
                if ($this->validateDatabaseLimit) {
                    // Take a row-level lock on the server before counting existing databases so
                    // concurrent create requests serialize here instead of all passing the limit
                    // check before any of them commit. Previously the count() ran outside any
                    // transaction with no lock, so a burst of simultaneous requests each saw
                    // "under the limit" and all created a database, bypassing the per-server
                    // limit. (GHSA-fgmm-w5cx-vrfw / GHSA-jw2v-cq5x-q68g)
                    Server::query()->whereKey($server->id)->lockForUpdate()->firstOrFail();

                    if (!$server->allowsDatabases()) {
                        throw new TooManyDatabasesException();
                    }

                    if ($server->hasDatabaseLimit() && $server->databases()->count() >= $server->database_limit) {
                        throw new TooManyDatabasesException();
                    }
                }

                // Protect against developer mistakes... This is intentionally checked after the
                // database limit so that a server which has reached its limit reports that error
                // first, regardless of the name that was supplied.
                if (empty($data['database']) || !preg_match(self::MATCH_NAME_REGEX, $data['database'])) {
                    throw new \InvalidArgumentException('The database name passed to DatabaseManagementService::handle MUST be prefixed with "s{server_id}_".');
                }

                $data = array_merge($data, [
                    'server_id' => $server->id,
                    'username' => sprintf('u%d_%s', $server->id, str_random(10)),
                    'password' => $this->encrypter->encrypt(
                        Utilities::randomStringWithSpecialCharacters(24)
                    ),
                ]);

                $database = $this->createModel($data);
                $driver = $this->drivers->forHost($database->host);
                if ($driver instanceof MysqlDriver) {
                    $driver->validateGrantName($database->database);
                }

                $password = $this->encrypter->decrypt($database->password);
                $provisioningStarted = true;
                $driver->provisionDatabase(
                    $database->database,
                    $database->username,
                    $password,
                    $database->remote,
                    $database->max_connections,
                );

                return $database;
            });
        } catch (\Exception $exception) {
            try {
                if ($provisioningStarted && $database instanceof Database) {
                    $this->drivers->forHost($database->host)->dropDatabase(
                        $database->database,
                        $database->username,
                        $database->remote,
                    );
                }
            } catch (\Exception $deletionException) {
                // Do nothing here. We've already encountered an issue before this point so no
                // reason to prioritize this error over the initial one.
            }

            throw $exception;
        }
    }

    /**
     * Delete a database from the given host server.
     *
     * @throws \Exception
     */
    public function delete(Database $database): ?bool
    {
        return $this->connection->transaction(function () use ($database) {
            $current = Database::query()->whereKey($database->id)->lockForUpdate()->first();
            if ($current === null) {
                return null;
            }

            $this->drivers->forHost($current->host)->dropDatabase(
                $current->database,
                $current->username,
                $current->remote,
            );

            return $database->delete();
        });
    }

    public function repairGrant(int $databaseId): bool
    {
        return $this->connection->transaction(function () use ($databaseId) {
            // Coordinate with deletion and password rotation before modifying the account.
            $database = Database::query()->whereKey($databaseId)->lockForUpdate()->first();
            if ($database === null) {
                return false;
            }

            $driver = $this->drivers->forHost($database->host);

            return $driver instanceof MysqlDriver
                && $driver->repairDatabaseGrant($database->database, $database->username, $database->remote);
        });
    }

    /**
     * Create the database if there is not an identical match in the DB. While you can technically
     * have the same name across multiple hosts, for the sake of keeping this logic easy to understand
     * and avoiding user confusion we will ignore the specific host and just look across all hosts.
     *
     * @throws DuplicateDatabaseNameException
     * @throws \Throwable
     */
    protected function createModel(array $data): Database
    {
        $exists = Database::query()->where('server_id', $data['server_id'])
            ->where('database', $data['database'])
            ->exists();

        if ($exists) {
            throw new DuplicateDatabaseNameException('A database with that name already exists for this server.');
        }

        $database = (new Database())->forceFill($data);
        $database->saveOrFail();
        $database->load('host');

        return $database;
    }
}

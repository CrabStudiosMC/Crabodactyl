<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Databases\Hosts;

use Pterodactyl\Models\DatabaseHost;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Contracts\Encryption\Encrypter;
use Pterodactyl\Extensions\Databases\DatabaseDriverFactory;
use Pterodactyl\Contracts\Repository\DatabaseHostRepositoryInterface;

class HostUpdateService
{
    public function __construct(
        private ConnectionInterface $connection,
        private DatabaseDriverFactory $drivers,
        private Encrypter $encrypter,
        private DatabaseHostRepositoryInterface $repository,
    ) {
    }

    /**
     * Update a database host and persist to the database.
     *
     * The driver is intentionally not updatable: changing the engine on a host
     * that has provisioned databases is destructive (the existing logins live on
     * the old engine). Admins must delete + re-add to switch engine.
     *
     * @throws \Throwable
     */
    public function handle(int $hostId, array $data): DatabaseHost
    {
        if (!empty(array_get($data, 'password'))) {
            $data['password'] = $this->encrypter->encrypt($data['password']);
        } else {
            unset($data['password']);
        }

        unset($data['driver']);

        return $this->connection->transaction(function () use ($data, $hostId) {
            $host = $this->repository->update($hostId, $data);
            $this->drivers->forHost($host)->testConnection();

            return $host;
        });
    }
}

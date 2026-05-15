<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Databases;

use Webmozart\Assert\Assert;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Database;
use Pterodactyl\Models\DatabaseHost;
use Illuminate\Support\Collection;
use Pterodactyl\Exceptions\Service\Database\NoSuitableDatabaseHostException;

class DeployServerDatabaseService
{
    public function __construct(private DatabaseManagementService $managementService)
    {
    }

    /**
     * @throws \Throwable
     * @throws \Pterodactyl\Exceptions\Service\Database\TooManyDatabasesException
     * @throws \Pterodactyl\Exceptions\Service\Database\DatabaseClientFeatureNotEnabledException
     */
    public function handle(Server $server, array $data): Database
    {
        Assert::notEmpty($data['database'] ?? null);
        Assert::notEmpty($data['remote'] ?? null);

        // Default to mysql when the caller doesn't pick. This keeps existing API
        // integrations deterministic after a Postgres host is added — Postgres
        // requires an explicit driver in the request.
        $driver = $data['driver'] ?? DatabaseHost::DRIVER_MYSQL;

        $hosts = $this->candidateHosts($server, $driver);
        if ($hosts->isEmpty()) {
            throw new NoSuitableDatabaseHostException();
        }

        $nodeHosts = $hosts->where('node_id', $server->node_id);

        if ($nodeHosts->isEmpty() && !config('pterodactyl.client_features.databases.allow_random')) {
            throw new NoSuitableDatabaseHostException();
        }

        $chosen = ($nodeHosts->isEmpty() ? $hosts : $nodeHosts)->random();

        return $this->managementService->create($server, [
            'database_host_id' => $chosen->id,
            'database' => DatabaseManagementService::generateUniqueDatabaseName($data['database'], $server->id),
            'remote' => $data['remote'],
        ]);
    }

    /**
     * Returns the set of database drivers a given server can actually use:
     * any driver that has at least one host visible to the server (a node-local
     * host, or any host when allow_random is enabled).
     *
     * @return string[]
     */
    public function eligibleDriversForServer(Server $server): array
    {
        $hosts = $this->candidateHosts($server, null);
        if ($hosts->isEmpty()) {
            return [];
        }

        $allowRandom = (bool) config('pterodactyl.client_features.databases.allow_random');
        $visible = $allowRandom ? $hosts : $hosts->where('node_id', $server->node_id);

        return $visible->pluck('driver')
            ->map(fn ($d) => $d ?: DatabaseHost::DRIVER_MYSQL)
            ->unique()
            ->values()
            ->all();
    }

    private function candidateHosts(Server $server, ?string $driver): Collection
    {
        $query = DatabaseHost::query();
        if ($driver !== null) {
            $query->where('driver', $driver);
        }

        return $query->get()->toBase();
    }
}

<?php

namespace Pterodactyl\Contracts\Elytra;

use Pterodactyl\Models\Server;

/**
 * Optional lifecycle hook for handlers with database-backed request data that must be resolved
 * and persisted before the durable job can perform network I/O.
 */
interface PreparesJobData
{
    public function prepareJobData(Server $server, array $jobData): array;
}

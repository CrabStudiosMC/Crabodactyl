<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Allocations;

use Webmozart\Assert\Assert;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Allocation;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Exceptions\Service\Allocation\AutoAllocationNotEnabledException;
use Pterodactyl\Exceptions\Service\Allocation\NoAutoAllocationSpaceAvailableException;

class FindAssignableAllocationService
{
    /**
     * FindAssignableAllocationService constructor.
     */
    public function __construct(
        private AssignmentService $service,
        private ConnectionInterface $connection,
    ) {
    }

    /**
     * Finds an existing unassigned allocation and attempts to assign it to the given server. If
     * no allocation can be found, a new one will be created with a random port between the defined
     * range from the configuration.
     *
     * @throws \Pterodactyl\Exceptions\DisplayException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\CidrOutOfRangeException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\InvalidPortMappingException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\PortOutOfRangeException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\TooManyPortsInRangeException
     */
    public function handle(Server $server): Allocation
    {
        if (!config('pterodactyl.client_features.allocations.enabled')) {
            throw new AutoAllocationNotEnabledException();
        }

        // Validate that the server has a valid primary allocation IP
        if (!$server->allocation) {
            throw new \Pterodactyl\Exceptions\DisplayException("Server has no primary allocation");
        }
        
        $allocationIp = $server->allocation->ip;
        
        // If it's not a valid IP, try to resolve it as a hostname
        if (!filter_var($allocationIp, FILTER_VALIDATE_IP)) {
            $resolvedIp = gethostbyname($allocationIp);
            
            // If gethostbyname fails, it returns the original hostname
            if ($resolvedIp === $allocationIp || !filter_var($resolvedIp, FILTER_VALIDATE_IP)) {
                throw new \Pterodactyl\Exceptions\DisplayException(
                    "Cannot resolve allocation IP/hostname '{$allocationIp}' to a valid IP address"
                );
            }
            
            // Use the resolved IP for allocation operations
            $allocationIp = $resolvedIp;
        }

        return $this->connection->transaction(function () use ($server, $allocationIp) {
            // Serialise requests that draw from the same pool even when there is no free row to lock.
            $node = $server->node()->lockForUpdate()->firstOrFail();
            $allocation = $node->allocations()
                ->where('ip', $allocationIp)
                ->whereNull('server_id')
                ->inRandomOrder()
                ->lockForUpdate()
                ->first() ?? $this->createNewAllocation($node, $allocationIp);

            $allocation->skipValidation()->update(['server_id' => $server->id]);

            return $allocation->refresh();
        }, 5);
    }

    /**
     * Create a new allocation on the server's node with a random port from the defined range
     * in the settings. If there are no matches in that range, or something is wrong with the
     * range information provided an exception will be raised.
     *
     * @throws \Pterodactyl\Exceptions\DisplayException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\CidrOutOfRangeException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\InvalidPortMappingException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\PortOutOfRangeException
     * @throws \Pterodactyl\Exceptions\Service\Allocation\TooManyPortsInRangeException
     */
    protected function createNewAllocation(Node $node, string $resolvedIp): Allocation
    {
        $start = config('pterodactyl.client_features.allocations.range_start', null);
        $end = config('pterodactyl.client_features.allocations.range_end', null);

        if (!$start || !$end) {
            throw new NoAutoAllocationSpaceAvailableException();
        }

        Assert::integerish($start);
        Assert::integerish($end);

        // Get all of the currently allocated ports for the node so that we can figure out
        // which port might be available.
        $ports = $node->allocations()
            ->where('ip', $resolvedIp)
            ->whereBetween('port', [$start, $end])
            ->lockForUpdate()
            ->pluck('port');

        // Compute the difference of the range and the currently created ports, finding
        // any port that does not already exist in the database. We will then use this
        // array of ports to create a new allocation to assign to the server.
        $available = array_diff(range($start, $end), $ports->toArray());

        // If we've already allocated all of the ports, just abort.
        if (empty($available)) {
            throw new NoAutoAllocationSpaceAvailableException();
        }

        // Pick a random port out of the remaining available ports.
        /** @var int $port */
        $port = $available[array_rand($available)];

        $this->service->handle($node, [
            'allocation_ip' => $resolvedIp,
            'allocation_ports' => [$port],
        ]);

        return $node->allocations()
            ->where('ip', $resolvedIp)
            ->where('port', $port)
            ->whereNull('server_id')
            ->lockForUpdate()
            ->first() ?? throw new NoAutoAllocationSpaceAvailableException();
    }
}

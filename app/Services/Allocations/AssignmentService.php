<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Allocations;

use IPTools\Network;
use Pterodactyl\Models\Node;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Contracts\Repository\AllocationRepositoryInterface;
use Pterodactyl\Exceptions\Service\Allocation\CidrOutOfRangeException;
use Pterodactyl\Exceptions\Service\Allocation\PortOutOfRangeException;
use Pterodactyl\Exceptions\Service\Allocation\InvalidPortMappingException;
use Pterodactyl\Exceptions\Service\Allocation\TooManyPortsInRangeException;

class AssignmentService
{
    public const CIDR_MAX_BITS = 25;
    public const CIDR_MIN_BITS = 32;
    public const PORT_FLOOR = 1024;
    public const PORT_CEIL = 65535;
    public const PORT_RANGE_LIMIT = 100000;
    public const PORT_RANGE_REGEX = '/^(\d{4,5})-(\d{4,5})$/';

    /**
     * AssignmentService constructor.
     */
    public function __construct(protected AllocationRepositoryInterface $repository, protected ConnectionInterface $connection)
    {
    }

    /**
     * Insert allocations into the database and link them to a specific node.
     *
     * @throws DisplayException
     * @throws CidrOutOfRangeException
     * @throws InvalidPortMappingException
     * @throws PortOutOfRangeException
     * @throws TooManyPortsInRangeException
     */
    public function handle(Node $node, array $data, bool $returnCreated = false): array
    {
        $explode = explode('/', $data['allocation_ip']);
        if (count($explode) !== 1) {
            if (!ctype_digit($explode[1]) || ($explode[1] > self::CIDR_MIN_BITS || $explode[1] < self::CIDR_MAX_BITS)) {
                throw new CidrOutOfRangeException();
            }
        }

        try {
            // TODO: how should we approach supporting IPv6 with this?
            // gethostbyname only supports IPv4, but the alternative (dns_get_record) returns
            // an array of records, which is not ideal for this use case, we need a SINGLE
            // IP to use, not multiple.
            $underlying = gethostbyname($data['allocation_ip']);
            
            // Validate that gethostbyname returned a valid IP
            if (!filter_var($underlying, FILTER_VALIDATE_IP)) {
                throw new DisplayException("gethostbyname returned invalid IP address: {$underlying} for input: {$data['allocation_ip']}");
            }
            
            $parsed = Network::parse($underlying);
        } catch (\Exception $exception) {
            /* @noinspection PhpUndefinedVariableInspection */
            throw new DisplayException("Could not parse provided allocation IP address ({$underlying}): {$exception->getMessage()}", $exception);
        }

        $ports = [];
        foreach ($data['allocation_ports'] as $port) {
            if (preg_match(self::PORT_RANGE_REGEX, $port, $matches)) {
                $start = (int) $matches[1];
                $end = (int) $matches[2];
            } elseif (is_digit($port)) {
                $start = $end = (int) $port;
            } else {
                throw new InvalidPortMappingException($port);
            }

            if ($start > $end || $start <= self::PORT_FLOOR || $end > self::PORT_CEIL) {
                throw new PortOutOfRangeException();
            }
            if ($end - $start + 1 > self::PORT_RANGE_LIMIT) {
                throw new TooManyPortsInRangeException();
            }

            for ($i = $start; $i <= $end; ++$i) {
                $ports[$i] = $i;
                if ($returnCreated && count($ports) > 1000) {
                    throw new TooManyPortsInRangeException();
                }
            }
        }

        return $this->connection->transaction(function () use ($node, $data, $parsed, $ports, $returnCreated) {
            $created = [];
            foreach ($parsed as $ip) {
                $address = (string) $ip;
                if (!filter_var($address, FILTER_VALIDATE_IP)) {
                    throw new DisplayException("Invalid IP address generated: {$address}");
                }

                foreach (array_chunk($ports, 1000) as $chunk) {
                    $rows = array_map(fn (int $port) => [
                        'node_id' => $node->id,
                        'ip' => $address,
                        'port' => $port,
                        'ip_alias' => $data['allocation_alias'] ?? null,
                        'server_id' => null,
                    ], $chunk);

                    // The server form must never select an existing allocation after a conflict.
                    if (!$returnCreated) {
                        $this->repository->insertIgnore($rows);
                        continue;
                    }

                    $this->repository->insert($rows);
                    $ids = $node->allocations()->where('ip', $address)->whereIn('port', $chunk)->pluck('id', 'port');
                    foreach ($chunk as $port) {
                        $created[] = ['id' => $ids[$port], 'text' => "{$address}:{$port}"];
                    }
                }
            }

            return $created;
        });
    }
}

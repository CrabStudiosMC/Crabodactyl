<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Models\Filters;

use Pterodactyl\Models\User;
use Pterodactyl\Models\Permission;
use Spatie\QueryBuilder\Filters\Filter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;

class MultiFieldServerFilter implements Filter
{
    /**
     * If we detect that the value matches an IPv4 address we will use a different type of filtering
     * to look at the allocations.
     */
    private const IPV4_REGEX = '/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}(\:\d{1,5})?$/';

    public function __construct(private User $user)
    {
    }

    /**
     * A multi-column filter for the servers table that allows you to pass in a single value and
     * search across multiple columns. This allows us to provide a very generic search ability for
     * the frontend.
     *
     * @param string $value
     */
    public function __invoke(Builder $query, mixed $value, string $property): void
    {
        if ($query->getQuery()->from !== 'servers') {
            throw new \BadMethodCallException('Cannot use the MultiFieldServerFilter against a non-server model.');
        }

        if (preg_match(self::IPV4_REGEX, $value) || preg_match('/^:\d{1,5}$/', $value)) {
            [$ip, $port] = array_pad(explode(':', $value, 2), 2, null);
            $query->whereExists(function (QueryBuilder $allocations) use ($ip, $port) {
                $allocations->selectRaw('1')->from('allocations')
                    ->whereColumn('allocations.server_id', 'servers.id')
                    ->when($ip !== '', fn (QueryBuilder $query) => $query->where('allocations.ip', $ip))
                    ->when($port !== null, fn (QueryBuilder $query) => $query->where('allocations.port', 'LIKE', "$port%"));

                if (!$this->user->root_admin) {
                    $allocations->where(function (QueryBuilder $visible) {
                        $visible->whereColumn('allocations.id', 'servers.allocation_id')
                            ->orWhere('servers.owner_id', $this->user->id)
                            ->orWhereExists(function (QueryBuilder $subusers) {
                                $subusers->selectRaw('1')->from('subusers')
                                    ->whereColumn('subusers.server_id', 'servers.id')
                                    ->where('subusers.user_id', $this->user->id)
                                    ->whereJsonContains('subusers.permissions', Permission::ACTION_ALLOCATION_READ);
                            });
                    });
                }
            });

            return;
        }

        $query
            ->where(function (Builder $builder) use ($value) {
                $builder->where('servers.uuid', $value)
                    ->orWhere('servers.uuid', 'LIKE', "$value%")
                    ->orWhere('servers.uuidShort', $value)
                    ->orWhere('servers.external_id', $value)
                    ->orWhereRaw('LOWER(servers.name) LIKE ?', ["%$value%"]);
            });
    }
}

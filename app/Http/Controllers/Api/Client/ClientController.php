<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Client;

use Illuminate\Http\Response;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Permission;
use Spatie\QueryBuilder\QueryBuilder;
use Spatie\QueryBuilder\AllowedFilter;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Models\Filters\MultiFieldServerFilter;
use Pterodactyl\Transformers\Api\Client\ServerTransformer;
use Pterodactyl\Http\Requests\Api\Client\GetServersRequest;
use Pterodactyl\Transformers\Api\Client\ServerSummaryTransformer;
use Pterodactyl\Http\Requests\Api\Client\UpdateServerOrderRequest;

class ClientController extends ClientApiController
{
    /**
     * ClientController constructor.
     */
    public function __construct()
    {
        parent::__construct();
    }

    /**
     * Return all the servers available to the client making the API
     * request, including servers the user has access to as a subuser.
     */
    public function index(GetServersRequest $request): array
    {
        $user = $request->user();
        $summary = $request->query('view') === 'summary';
        $transformer = $this->getTransformer($summary ? ServerSummaryTransformer::class : ServerTransformer::class);

        // Start the query builder and ensure we eager load any requested relationships from the request.
        $query = Server::query();
        if ($summary) {
            $query->with('node.location')->withExists('transfer');
        } else {
            $query->with($this->getIncludesForTransformer($transformer, ['node']));
        }

        $builder = QueryBuilder::for(
            $query
        )->allowedFilters([
            'uuid',
            'name',
            'description',
            'external_id',
            AllowedFilter::custom('*', new MultiFieldServerFilter($user)),
        ]);

        $type = $request->input('type');
        // Either return all the servers the user has access to because they are an admin `?type=admin` or
        // just return all the servers the user has access to because they are the owner or a subuser of the
        // server. If ?type=admin-all is passed all servers on the system will be returned to the user, rather
        // than only servers they can see because they are an admin.
        if (in_array($type, ['admin', 'admin-all'])) {
            // If they aren't an admin but want all the admin servers don't fail the request, just
            // make it a query that will never return any results back.
            if (!$user->root_admin) {
                $builder->whereRaw('1 = 2');
            } else {
                $builder = $type === 'admin-all'
                    ? $builder
                    : $builder->whereNotIn('servers.id', $user->accessibleServers()->select('servers.id'));
            }
        } elseif ($type === 'owner') {
            $builder = $builder->where('servers.owner_id', $user->id);
        } elseif ($type === 'all') {
            // Yes, I'm well aware this and the one below it are the same function, shut Up, I know. it's not a bug
            $builder = $builder->whereIn('servers.id', $user->accessibleServers()->select('servers.id'));
        } else {
            $builder = $builder->whereIn('servers.id', $user->accessibleServers()->select('servers.id'));
        }

        $order = $user->server_order ?? [];
        if ($order !== []) {
            $clauses = [];
            foreach ($order as $position => $uuid) {
                $clauses[] = 'WHEN ? THEN ' . $position;
            }

            // Apply the personal order before pagination; new servers follow in a stable order.
            $builder->orderByRaw('CASE servers.uuid ' . implode(' ', $clauses) . ' ELSE ' . count($order) . ' END', $order);
        }
        $builder->orderBy('servers.id');

        $defaultPageSize = $summary ? config('pterodactyl.paginate.frontend.servers', 15) : 50;
        $pageSize = max(1, min((int) $request->query('per_page', $defaultPageSize), 100));
        $servers = $builder->paginate($pageSize)->appends($request->query());

        return $this->fractal->transformWith($transformer)->collection($servers)->toArray();
    }

    public function updateOrder(UpdateServerOrderRequest $request): Response
    {
        $user = $request->user();
        $order = $request->validated('order');
        $servers = Server::query()->whereIn('servers.uuid', $order);
        if (!$user->root_admin) {
            $servers->whereIn('servers.id', $user->accessibleServers()->select('servers.id'));
        }

        if ($servers->count() !== count($order)) {
            throw ValidationException::withMessages(['order' => 'The order must only contain servers available to your account.']);
        }

        $user->server_order = $order;
        $user->save();

        return $this->returnNoContent();
    }

    /**
     * Returns all the subuser permissions available on the system.
     */
    public function permissions(): array
    {
        return [
            'object' => 'system_permissions',
            'attributes' => [
                'permissions' => Permission::permissions(),
            ],
        ];
    }
}

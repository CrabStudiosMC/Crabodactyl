<?php

namespace Pterodactyl\Services\Users;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Bus;
use Pterodactyl\Jobs\Server\RevokeDaemonUserAccess;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;

class DaemonUserRevocationService
{
    public function forServer(User $user, Server $server): void
    {
        $this->dispatch($user, new RevokeDaemonUserAccess($server->node_id, $user->id, $user->uuid, $server->uuid));
    }

    public function forAccount(User $user, bool $wasRootAdmin = false): void
    {
        $nodes = Node::query()->whereHas('servers', function (Builder $servers) use ($user, $wasRootAdmin) {
            if (!$user->root_admin && !$wasRootAdmin) {
                $servers->where(function (Builder $servers) use ($user) {
                    $servers->where('owner_id', $user->id)
                        ->orWhereHas('subusers', fn (Builder $subusers) => $subusers->where('user_id', $user->id));
                });
            }
        });

        foreach ($nodes->pluck('id') as $nodeId) {
            $this->dispatch($user, new RevokeDaemonUserAccess($nodeId, $user->id, $user->uuid));
        }
    }

    private function dispatch(User $user, RevokeDaemonUserAccess $job): void
    {
        $user->getConnection()->afterCommit(function () use ($job) {
            try {
                Bus::dispatch($job);
            } catch (\Throwable $exception) {
                // A queue failure must not report a committed account change as failed.
                report($exception);

                if (config('queue.default') !== 'sync') {
                    try {
                        Bus::dispatchNow($job);
                    } catch (\Throwable $exception) {
                        report($exception);
                    }
                }
            }
        });
    }
}

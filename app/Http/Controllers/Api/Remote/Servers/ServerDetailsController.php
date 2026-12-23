<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Remote\Servers;

use Illuminate\Http\Request;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Eggs\EggConfigurationService;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;
use Pterodactyl\Repositories\Eloquent\ServerRepository;
use Pterodactyl\Http\Resources\Daemon\ServerConfigurationCollection;
use Pterodactyl\Services\Servers\ServerConfigurationStructureService;

class ServerDetailsController extends Controller
{
    /**
     * ServerConfigurationController constructor.
     */
    public function __construct(
        protected ConnectionInterface $connection,
        private ServerRepository $repository,
        private ServerConfigurationStructureService $configurationStructureService,
        private EggConfigurationService $eggConfigurationService,
    ) {
    }

    /**
     * Returns details about the server that allows Wings to self-recover and ensure
     * that the state of the server matches the Panel at all times.
     *
     * @throws \Pterodactyl\Exceptions\Repository\RecordNotFoundException
     */
    public function __invoke(Request $request, string $uuid): JsonResponse
    {
        $server = $this->repository->getByUuid($uuid);

        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');
        if ($server->node_id !== $node->id) {
            // The source can start streaming before the admin request commits. Wait for
            // its reservation before granting the recipient access to configuration secrets.
            $server = $this->connection->transaction(function () use ($server, $node) {
                $server = Server::query()->sharedLock()->findOrFail($server->id);
                $transfer = $server->transfer;
                if (!$transfer || $transfer->archived || $transfer->old_node !== $server->node_id || $transfer->new_node !== $node->id) {
                    throw new HttpForbiddenException('You do not have permission to access this server.');
                }

                $allocations = $server->allocations()->where('node_id', $node->id)->get();
                $primary = $allocations->find($transfer->new_allocation);
                if (!$primary) {
                    throw new HttpForbiddenException('You do not have permission to access this server.');
                }

                // Build the incoming environment with its reserved ports. Ownership only
                // changes in the database when the destination reports success.
                $server->node()->associate($node);
                $server->allocation_id = $primary->id;
                $server->setRelation('allocation', $primary);
                $server->setRelation('allocations', $allocations);

                return $server;
            });
        }

        return new JsonResponse([
            'settings' => $this->configurationStructureService->handle($server),
            'process_configuration' => $this->eggConfigurationService->handle($server),
        ]);
    }

    /**
     * Lists all servers with their configurations that are assigned to the requesting node.
     */
    public function list(Request $request): ServerConfigurationCollection
    {
        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');

        // Avoid run-away N+1 SQL queries by preloading the relationships that are used
        // within each of the services called below.
        $servers = Server::query()->with('allocations', 'egg', 'mounts', 'variables', 'location')
            ->where('node_id', $node->id)
            // If you don't cast this to a string you'll end up with a stringified per_page returned in
            // the metadata, and then Wings will panic crash as a result.
            ->paginate((int) $request->input('per_page', 50));

        return new ServerConfigurationCollection($servers);
    }

    /**
     * Resets the state of all servers on the node to be normal. This is triggered
     * when Wings restarts and is useful for ensuring that any servers on the node
     * do not get incorrectly stuck in installing/restoring from backup states since
     * a Wings reboot would completely stop those processes.
     *
     * @throws \Throwable
     */
    public function resetState(Request $request): JsonResponse
    {
        $node = $request->attributes->get('node');

        // Get all the servers that are currently marked as restoring from a backup
        // on this node that do not have a failed backup tracked in the audit logs table
        // as well.
        //
        // For each of those servers we'll track a new audit log entry to mark them as
        // failed and then update them all to be in a valid state.
        $servers = Server::query()
            ->with([
                'activity' => fn ($builder) => $builder
                    ->where('activity_logs.event', 'server:backup.restore-started')
                    ->latest('timestamp'),
            ])
            ->where('node_id', $node->id)
            ->where('status', Server::STATUS_RESTORING_BACKUP)
            // A daemon restart no longer proves a restore failed: Elytra persists
            // prepared/committed filesystem checkpoints and reconciles them after
            // startup. Keep the Panel conflict state until that durable job sends
            // its canonical terminal callback.
            ->whereDoesntHave('elytraJobs', fn ($query) => $query
                ->where('job_type', 'backup_restore')
                ->whereIn('status', [
                    ElytraJob::STATUS_PENDING,
                    ElytraJob::STATUS_SUBMITTED,
                    ElytraJob::STATUS_RUNNING,
                ]))
            ->get();

        $this->connection->transaction(function () use ($node, $servers) {
            /** @var Server $server */
            foreach ($servers as $server) {
                /** @var \Pterodactyl\Models\ActivityLog|null $activity */
                $activity = $server->activity->first();
                if (!is_null($activity)) {
                    if ($subject = $activity->subjects->where('subject_type', 'backup')->first()) {
                        // Just create a new audit entry for this event and update the server state
                        // so that power actions, file management, and backups can resume as normal.
                        Activity::event('server:backup.restore-failed')
                            ->subject($server, $subject->subject)
                            ->property('name', $subject->subject->name)
                            ->log();
                    }
                }
            }

            // Legacy installing states have no durable recovery contract and can
            // still be reset wholesale. Only the restore rows selected above are
            // safe to clear; a second broad update would accidentally include the
            // active durable restores that were deliberately excluded.
            Server::query()->where('node_id', $node->id)
                ->where('status', Server::STATUS_INSTALLING)
                ->update(['status' => null]);

            Server::query()->whereKey($servers->modelKeys())
                ->where('status', Server::STATUS_RESTORING_BACKUP)
                ->update(['status' => null]);
        });

        return new JsonResponse([], JsonResponse::HTTP_NO_CONTENT);
    }
}

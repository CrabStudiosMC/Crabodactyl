<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Transformers\Api\Client;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\Allocation;
use League\Fractal\Resource\Collection;

class ServerSummaryTransformer extends BaseClientTransformer
{
    protected array $defaultIncludes = ['allocations'];

    public function getResourceName(): string
    {
        return Server::RESOURCE_NAME;
    }

    /**
     * Transform a server for server lists. This intentionally preserves the
     * fields consumed by the panel while avoiding startup, egg, variable, and
     * secondary allocation lookups.
     */
    public function transform(Server $server): array
    {
        $user = $this->request->user();

        return [
            'server_owner' => $user->id === $server->owner_id,
            'identifier' => $server->uuidShort,
            'internal_id' => $server->id,
            'uuid' => $server->uuid,
            'name' => $server->name,
            'node' => $server->node->name,
            'location' => [
                'short' => $server->node->location->short,
                'long' => $server->node->location->long,
            ],
            'is_node_under_maintenance' => $server->node->isUnderMaintenance(),
            'sftp_details' => [
                'ip' => $server->node->fqdn,
                'port' => $server->node->daemonSFTP,
            ],
            'sftp_alias' => [
                'ip' => $server->node->SFTPAliasAddress,
                'port' => $server->node->SFTPAliasPort,
            ],
            'description' => $server->description,
            'limits' => [
                'memory' => $server->memory,
                'overhead_memory' => $server->overhead_memory,
                'swap' => $server->swap,
                'disk' => $server->disk,
                'io' => $server->io,
                'cpu' => $server->cpu,
                'threads' => $server->threads,
                'oom_disabled' => $server->oom_disabled,
            ],
            'invocation' => '',
            'docker_image' => $server->image,
            'egg_features' => [],
            'egg' => '',
            'feature_limits' => [
                'databases' => $server->database_limit,
                'allocations' => $server->allocation_limit,
                'backups' => $server->backup_limit,
                'backupStorageMb' => $server->backup_storage_limit,
            ],
            'status' => $server->status,
            'is_suspended' => $server->isSuspended(),
            'is_installing' => !$server->isInstalled(),
            'is_transferring' => (bool) $server->transfer_exists,
            'backup_disk' => $server->node->backupDisk,
            'backup_integrity' => [
                'status' => $server->backup_integrity_status,
                'mode' => $server->backup_integrity_mode,
                'checked_at' => optional($server->backup_integrity_checked_at)->toIso8601String(),
                'error' => $server->backup_integrity_error,
            ],
        ];
    }

    /**
     * Return only the primary allocation, without notes, for list rendering.
     *
     * @throws \Pterodactyl\Exceptions\Transformer\InvalidTransformerLevelException
     */
    public function includeAllocations(Server $server): Collection
    {
        $transformer = $this->makeTransformer(AllocationTransformer::class);

        if (!$server->allocation) {
            return $this->collection([], $transformer, Allocation::RESOURCE_NAME);
        }

        $primary = clone $server->allocation;
        $primary->notes = null;
        $primary->setRelation('server', $server);

        return $this->collection([$primary], $transformer, Allocation::RESOURCE_NAME);
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Transformers\Api\Client;

use Pterodactyl\Models\Allocation;

class AllocationTransformer extends BaseClientTransformer
{
    /**
     * Return the resource name for the JSONAPI output.
     */
    public function getResourceName(): string
    {
        return 'allocation';
    }

    public function transform(Allocation $model): array
    {
        // Avoid lazy-loading $model->server here — when transforming a collection
        // that triggers a query per allocation. Callers are expected to either
        // eager-load the relation or seed it via setRelation() so this check
        // resolves to an in-memory comparison.
        $server = $model->relationLoaded('server') ? $model->getRelation('server') : null;
        $isDefault = $server ? $server->allocation_id === $model->id : $model->server->allocation_id === $model->id;

        return [
            'id' => $model->id,
            'ip' => $model->ip,
            'ip_alias' => $model->ip_alias,
            'port' => $model->port,
            'notes' => $model->notes,
            'is_default' => $isDefault,
        ];
    }
}

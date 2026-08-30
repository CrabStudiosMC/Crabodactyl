<?php

namespace Pterodactyl\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $server_id
 * @property string $adapter
 * @property int $prune_generation
 * @property int $pruned_generation
 * @property int|null $repository_bytes
 * @property \Carbon\CarbonImmutable|null $last_pruned_at
 * @property \Carbon\CarbonImmutable|null $follow_up_prune_due_at
 * @property Server $server
 */
class BackupRepositoryState extends Model
{
    /** Rustic keeps newly unreferenced packs for a one-day safety grace. */
    public const PRUNE_FOLLOW_UP_DELAY_HOURS = 24;

    protected $guarded = ['id'];

    protected $casts = [
        'prune_generation' => 'integer',
        'pruned_generation' => 'integer',
        'repository_bytes' => 'integer',
        'last_pruned_at' => 'immutable_datetime',
        'follow_up_prune_due_at' => 'immutable_datetime',
    ];

    /** @return BelongsTo<Server, $this> */
    public function server(): BelongsTo
    {
        return $this->belongsTo(Server::class);
    }

    public function needsPruning(): bool
    {
        return $this->prune_generation > $this->pruned_generation;
    }

    public function hasPendingFollowUp(): bool
    {
        return $this->follow_up_prune_due_at !== null;
    }

    public function needsMaintenance(): bool
    {
        return $this->needsPruning() || $this->hasPendingFollowUp();
    }

    public function hasEstablishedBaseline(): bool
    {
        return $this->last_pruned_at !== null;
    }
}

<?php

namespace Pterodactyl\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Support\Facades\Cache;

class WorkerHeartbeat extends Job implements ShouldQueue, ShouldBeUnique
{
    // Limit the backlog during an outage, but allow recovery after a lost job.
    public int $uniqueFor = 300;

    public function __construct(private int $sentAt)
    {
    }

    public function handle(): void
    {
        // Processing an old backlog does not prove the queue is up to date.
        Cache::put('health:worker', $this->sentAt, now()->addDay());
    }
}

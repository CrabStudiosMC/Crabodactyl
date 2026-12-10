<?php

namespace Pterodactyl\Jobs\Server;

use Illuminate\Contracts\Queue\ShouldQueue;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Jobs\Job;
use Pterodactyl\Models\Node;
use Pterodactyl\Repositories\Daemon\DaemonServerRepository;

class RevokeDaemonUserAccess extends Job implements ShouldQueue
{
    public int $tries = 5;

    public function __construct(
        public int $nodeId,
        public int $userId,
        public string $userUuid,
        public ?string $serverUuid = null,
    ) {
        $this->queue = 'high';
    }

    public function backoff(): array
    {
        return [15, 60, 180, 300];
    }

    public function handle(DaemonServerRepository $repository): void
    {
        $node = Node::query()->find($this->nodeId);
        if (!$node) {
            return;
        }

        try {
            $repository->setNode($node)->deauthoriseUser(
                $this->userUuid,
                $this->serverUuid === null ? [] : [$this->serverUuid],
            );
        } catch (DaemonConnectionException $exception) {
            // Retain the legacy WebSocket revocation on older daemons. The job still fails
            // so that SFTP revocation is retried and an unsupported daemon remains visible.
            if ($this->serverUuid !== null && in_array($exception->getStatusCode(), [404, 405], true)) {
                $server = $node->servers()->where('uuid', $this->serverUuid)->first();
                if ($server) {
                    $repository->setServer($server)->revokeUserJTI($this->userId);
                }
            }

            throw $exception;
        }
    }
}

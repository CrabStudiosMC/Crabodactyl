<?php

namespace Pterodactyl\Tests\Integration\Api\Remote;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class ServerStateResetRecoveryTest extends IntegrationTestCase
{
    public function testDaemonRestartDoesNotClearAnActiveDurableRestore(): void
    {
        [$user, $activeRestore] = $this->generateTestAccount();
        $legacyRestore = $this->createServerModel([
            'owner_id' => $user->id,
            'node_id' => $activeRestore->node_id,
            'status' => Server::STATUS_RESTORING_BACKUP,
        ]);
        $installing = $this->createServerModel([
            'owner_id' => $user->id,
            'node_id' => $activeRestore->node_id,
            'status' => Server::STATUS_INSTALLING,
        ]);
        $activeRestore->update(['status' => Server::STATUS_RESTORING_BACKUP]);

        ElytraJob::create([
            'server_id' => $activeRestore->id,
            'user_id' => $user->id,
            'job_type' => 'backup_restore',
            'job_data' => ['operation' => 'restore'],
            'status' => ElytraJob::STATUS_RUNNING,
            'elytra_job_id' => 'durable-restore-id',
        ]);

        $node = $activeRestore->node;
        $this->withHeader('Authorization', 'Bearer ' . $node->daemon_token_id . '.' . decrypt($node->daemon_token))
            ->postJson('/api/remote/servers/reset')
            ->assertNoContent();

        $this->assertSame(Server::STATUS_RESTORING_BACKUP, $activeRestore->fresh()->status);
        $this->assertNull($legacyRestore->fresh()->status);
        $this->assertNull($installing->fresh()->status);
    }
}

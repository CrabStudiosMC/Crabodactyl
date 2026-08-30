<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\Permission;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class BackupIntegrityAuthorizationTest extends ClientApiIntegrationTestCase
{
    public function testReadPermissionCanQueueDurableIntegrityCheck(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->withArgs(fn (Server $candidate, string $jobType, array $data, $actor) => $candidate->is($server)
                && $jobType === 'backup_integrity'
                && $data === ['operation' => 'integrity', 'mode' => 'subset-5']
                && $actor->is($user))
            ->andReturn([
                'job_id' => '00000000-0000-4000-8000-000000000001',
                'elytra_job_id' => 'daemon-integrity-job',
                'status' => 'submitted',
                'message' => 'Job submitted to Elytra successfully.',
                'data' => ['operation' => 'integrity', 'mode' => 'subset-5'],
            ]);

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/integrity-check'), ['mode' => 'subset-5'])
            ->assertAccepted()
            ->assertJsonPath('job_id', '00000000-0000-4000-8000-000000000001')
            ->assertJsonPath('status', 'submitted')
            ->assertJsonPath('data.operation', 'integrity')
            ->assertJsonPath('data.mode', 'subset-5');
    }

    public function testIntegrityCheckStillRequiresBackupReadPermission(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_CREATE]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/integrity-check'), ['mode' => 'index'])
            ->assertForbidden();
    }

    public function testInvalidIntegrityModeIsRejectedBeforeJobSubmission(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/integrity-check'), ['mode' => 'subset-50'])
            ->assertBadRequest();
    }
}

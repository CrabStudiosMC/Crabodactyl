<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Pterodactyl\Models\Backup;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class ElytraJobsAuthorizationTest extends ClientApiIntegrationTestCase
{
    public function testUntypedJobListRequiresBackupReadPermission(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_CREATE]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/jobs'))
            ->assertForbidden();
    }

    public function testSubuserWithBackupReadPermissionCanListUntypedJobs(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_create',
            'job_data' => [
                'operation' => 'create',
                'backup_uuid' => '00000000-0000-4000-8000-000000000001',
                'name' => 'Test backup',
            ],
            'status' => ElytraJob::STATUS_RUNNING,
            'progress' => 50,
        ]);

        $this->actingAs($user)
            ->getJson($this->link($server, '/jobs'))
            ->assertOk()
            ->assertJsonPath('data.0.job_id', $job->uuid);
    }

    public function testActiveJobListExcludesCompletedJobsAndIsBounded(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $backup = Backup::factory()->create(['server_id' => $server->id]);

        ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_create',
            'job_data' => [
                'operation' => 'create',
                'backup_uuid' => $backup->uuid,
            ],
            'status' => ElytraJob::STATUS_COMPLETED,
        ]);

        foreach (range(1, 101) as $index) {
            ElytraJob::create([
                'server_id' => $server->id,
                'user_id' => $user->id,
                'job_type' => 'backup_create',
                'job_data' => [
                    'operation' => 'create',
                    'backup_uuid' => $backup->uuid,
                    'name' => "Active backup {$index}",
                ],
                'status' => ElytraJob::STATUS_RUNNING,
            ]);
        }

        $connection = DB::connection();
        $connection->flushQueryLog();
        $connection->enableQueryLog();

        try {
            $response = $this->actingAs($user)
                ->getJson($this->link($server, '/jobs?active=true'))
                ->assertOk()
                ->assertJsonCount(100, 'data');
            $queryCount = count($connection->getQueryLog());
        } finally {
            $connection->disableQueryLog();
        }

        $this->assertSame(
            [ElytraJob::STATUS_RUNNING],
            collect($response->json('data'))->pluck('status')->unique()->values()->all()
        );
        $this->assertLessThanOrEqual(10, $queryCount, 'Active job hydration should use a constant query count.');
    }
}

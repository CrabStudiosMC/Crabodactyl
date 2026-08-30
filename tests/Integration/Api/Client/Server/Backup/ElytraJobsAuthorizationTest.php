<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Illuminate\Support\Str;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\Permission;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class ElytraJobsAuthorizationTest extends ClientApiIntegrationTestCase
{
    public function testGenericEndpointRejectsMismatchedBackupJobIdentity(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $this->mock(ElytraRepository::class)->expects('createJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_create',
                'job_data' => ['operation' => 'delete_all'],
                'password' => 'password',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('errors.0.meta.source_field', 'job_type');

        $this->assertSame(0, ElytraJob::query()->where('server_id', $server->id)->count());
    }

    public function testGenericDeleteAllCannotBypassWebSessionPasswordConfirmation(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $this->mock(ElytraRepository::class)->expects('createJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_delete_all',
                'job_data' => ['operation' => 'delete_all'],
                'password' => 'wrong-password',
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'The password provided was not valid.');
    }

    public function testGenericDeleteAllCannotBypassWebSessionTotpConfirmation(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $user->forceFill(['use_totp' => true])->save();
        $this->mock(ElytraRepository::class)->expects('createJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_delete_all',
                'job_data' => ['operation' => 'delete_all'],
                'password' => 'password',
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Two-factor authentication code is required.');
    }

    public function testScopedApiKeyCanUseGenericDeleteAllWithoutInteractiveConfirmation(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $key = ApiKey::factory()->for($user)->create([
            'key_type' => ApiKey::TYPE_ACCOUNT,
        ]);
        $repository = $this->mock(ElytraRepository::class);
        $repository->allows('setServer')->withArgs(fn ($candidate) => $candidate->is($server))->andReturnSelf();
        $repository->expects('createJob')
            ->once()
            ->withArgs(fn (string $jobType, array $jobData, string $requestId) => $jobType === 'backup_delete_all'
                && $jobData === ['server_id' => $server->uuid, 'backups' => []]
                && Str::isUuid($requestId))
            ->andReturnUsing(fn (string $jobType, array $jobData, string $requestId) => [
                'job_id' => 'daemon-api-key-delete-all',
                'request_id' => $requestId,
            ]);

        $this->withHeader('Authorization', 'Bearer ' . $key->identifier . decrypt($key->token))
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_delete_all',
                'job_data' => ['operation' => 'delete_all'],
            ])
            ->assertOk()
            ->assertJsonPath('elytra_job_id', 'daemon-api-key-delete-all');
    }

    public function testGenericDeleteAllCannotBypassDeletePermission(): void
    {
        [$user, $server] = $this->generateTestAccount([
            Permission::ACTION_BACKUP_READ,
            Permission::ACTION_BACKUP_CREATE,
        ]);
        $this->mock(ElytraRepository::class)->expects('createJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/jobs'), [
                'job_type' => 'backup_delete_all',
                'job_data' => ['operation' => 'delete_all'],
                'password' => 'password',
            ])
            ->assertForbidden();
    }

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

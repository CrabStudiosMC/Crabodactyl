<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Subuser;
use PragmaRX\Google2FA\Google2FA;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\Event;
use Pterodactyl\Events\ActivityLogged;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Services\Backups\DownloadLinkService;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class BackupAuthorizationTest extends ClientApiIntegrationTestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('activeDeletionJobProvider')]
    public function testBackupLockCannotChangeAfterDeletionIsAdmitted(string $jobType): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_locked' => false,
        ]);
        $jobData = match ($jobType) {
            'backup_delete' => [
                'operation' => 'delete',
                'backup_uuid' => $backup->uuid,
            ],
            'backup_bulk_delete' => [
                'operation' => 'bulk_delete',
                'groups' => [[
                    'adapter_type' => $backup->disk,
                    'backups' => [['backup_uuid' => $backup->uuid]],
                ]],
            ],
            'backup_delete_all' => [
                'operation' => 'delete_all',
                'backups' => [['uuid' => $backup->uuid]],
            ],
        };
        ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => $jobType,
            'job_data' => $jobData,
            'status' => ElytraJob::STATUS_SUBMITTED,
        ]);

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/' . $backup->uuid . '/lock'))
            ->assertStatus(409)
            ->assertJsonPath('errors.0.detail', 'This backup is already queued for deletion, so its lock can no longer be changed.');

        $this->assertFalse($backup->fresh()->is_locked);
    }

    public static function activeDeletionJobProvider(): array
    {
        return [
            'single delete' => ['backup_delete'],
            'bulk delete' => ['backup_bulk_delete'],
            'delete all' => ['backup_delete_all'],
        ];
    }

    public function testSubuserWithDownloadPermissionCanRequestSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_DOWNLOAD]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'completed_at' => CarbonImmutable::now(),
        ]);

        $this->mock(DownloadLinkService::class)
            ->expects('handle')
            ->once()
            ->withArgs(fn (Backup $candidate, $actor) => $candidate->is($backup) && $actor->is($user))
            ->andReturn('https://node.example.test/download/backup?token=signed');

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups/' . $backup->uuid . '/download'))
            ->assertOk()
            ->assertJsonPath('object', 'signed_url')
            ->assertJsonPath('attributes.url', 'https://node.example.test/download/backup?token=signed');

        Event::assertDispatched(ActivityLogged::class, function (ActivityLogged $event) use ($backup) {
            return $event->is('backup:download')
                && $event->model->properties->get('backup_name') === $backup->name
                && $event->model->properties->get('download_requested') === true;
        });
        Event::assertNotDispatched(ActivityLogged::class, fn (ActivityLogged $event) => $event->is('backup:download-requested'));
    }

    public function testSubuserWithoutDownloadPermissionCannotRequestSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'completed_at' => CarbonImmutable::now(),
        ]);

        $this->mock(DownloadLinkService::class)->expects('handle')->never();

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups/' . $backup->uuid . '/download'))
            ->assertForbidden();

        Event::assertNotDispatched(
            ActivityLogged::class,
            fn (ActivityLogged $event) => $event->is('backup:download')
        );
    }

    public function testSubuserWithDownloadPermissionCanRequestBackupFilesSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_DOWNLOAD]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'completed_at' => CarbonImmutable::now(),
        ]);

        $paths = [bin2hex(random_bytes(8)), bin2hex(random_bytes(8))];
        $this->mock(DownloadLinkService::class)
            ->expects('handleFiles')
            ->once()
            ->withArgs(fn (Backup $candidate, $actor, $selection, $browse) => $candidate->is($backup)
                && $actor->is($user) && $selection === $paths && !$browse)
            ->andReturn('https://node.example.test/download/backup/files?token=signed');

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/' . $backup->uuid . '/download/files'), ['paths' => $paths])
            ->assertOk()
            ->assertJsonPath('object', 'signed_url')
            ->assertJsonPath('attributes.url', 'https://node.example.test/download/backup/files?token=signed');

        Event::assertDispatched(ActivityLogged::class, function (ActivityLogged $event) use ($backup) {
            return $event->is('backup:download')
                && $event->model->properties->get('backup_name') === $backup->name
                && $event->model->properties->get('download_requested') === true
                && $event->model->properties->get('download_mode') === 'selection';
        });
    }

    public function testSubuserWithoutDownloadPermissionCannotRequestBackupFilesSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount([Permission::ACTION_BACKUP_READ]);
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'completed_at' => CarbonImmutable::now(),
        ]);

        $this->mock(DownloadLinkService::class)->expects('handleFiles')->never();

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups/' . $backup->uuid . '/download/files'))
            ->assertForbidden();

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/' . $backup->uuid . '/download/files'), [
                'paths' => [bin2hex(random_bytes(8)), bin2hex(random_bytes(8))],
            ])
            ->assertForbidden();

        Event::assertNotDispatched(
            ActivityLogged::class,
            fn (ActivityLogged $event) => $event->is('backup:download')
        );
    }

    public function testNonRusticBackupCannotRequestBackupFilesSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'completed_at' => CarbonImmutable::now(),
        ]);
        // Simulate a historical/externally-written row that predates the
        // Rustic-only model validation. The endpoint must still fail closed.
        \Illuminate\Support\Facades\DB::table('backups')
            ->where('id', $backup->id)
            ->update(['disk' => 's3']);

        $this->mock(DownloadLinkService::class)->expects('handleFiles')->never();

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups/' . $backup->uuid . '/download/files'))
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Only Rustic backups support file downloads.');

        Event::assertNotDispatched(
            ActivityLogged::class,
            fn (ActivityLogged $event) => $event->is('backup:download')
        );
    }

    public function testFailedBackupCannotRequestBackupFilesSignedUrl(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_successful' => false,
            'completed_at' => CarbonImmutable::now(),
        ]);

        $this->mock(DownloadLinkService::class)->expects('handleFiles')->never();

        $this->actingAs($user)
            ->getJson($this->link($server, '/backups/' . $backup->uuid . '/download/files'))
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Cannot download an incomplete backup.');

        Event::assertNotDispatched(
            ActivityLogged::class,
            fn (ActivityLogged $event) => $event->is('backup:download')
        );
    }

    public function testLockedBackupCannotBeDeletedDirectly(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_locked' => true,
        ]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/' . $backup->uuid))
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Cannot delete a backup that is marked as locked.');
    }

    public function testDeleteAllCannotBypassALockedBackup(): void
    {
        [$user, $server] = $this->generateTestAccount();
        Backup::factory()->create(['server_id' => $server->id, 'is_locked' => false]);
        Backup::factory()->create(['server_id' => $server->id, 'is_locked' => true]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), ['password' => 'password'])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Cannot delete a backup that is marked as locked.');
    }

    public function testDeleteAllCanPurgeAnOrphanedRepositoryWithoutBackupRows(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->withArgs(fn ($candidate, string $jobType, array $jobData, $actor) => $candidate->is($server)
                && $jobType === 'backup_delete_all'
                && $jobData === ['operation' => 'delete_all']
                && $actor->is($user))
            ->andReturn(['job_id' => 'orphan-purge-job']);

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), ['password' => 'password'])
            ->assertOk()
            ->assertJsonPath('job_id', 'orphan-purge-job');
    }

    public function testDeleteAllRequiresTheWebSessionPasswordServerSide(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), ['password' => 'wrong-password'])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'The password provided was not valid.');
    }

    public function testRestoreRequiresTheWebSessionPasswordServerSide(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'completed_at' => CarbonImmutable::now(),
        ]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/' . $backup->uuid . '/restore'), [
                'password' => 'wrong-password',
                'truncate_directory' => true,
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'The password provided was not valid.');
    }

    public function testDeleteAllRequiresTotpForAWebSessionWhenEnabled(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $user->forceFill(['use_totp' => true])->save();
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), ['password' => 'password'])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'Two-factor authentication code is required.');
    }

    public function testDeleteAllRejectsMalformedTotpBeforeSubmitting(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $user->forceFill([
            'use_totp' => true,
            'totp_secret' => encrypt('JBSWY3DPEHPK3PXP'),
        ])->save();
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), [
                'password' => 'password',
                'totp_code' => 123456,
            ])
            ->assertBadRequest()
            ->assertJsonPath('errors.0.detail', 'The two-factor authentication code provided was not valid.');
    }

    public function testDeleteAllAcceptsAValidTotpAndPassword(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $google2FA = $this->app->make(Google2FA::class);
        $secret = $google2FA->generateSecretKey();
        $user->forceFill([
            'use_totp' => true,
            'totp_secret' => encrypt($secret),
        ])->save();
        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->andReturn(['job_id' => 'totp-confirmed-delete-all']);

        $this->actingAs($user)
            ->deleteJson($this->link($server, '/backups/delete-all'), [
                'password' => 'password',
                'totp_code' => $google2FA->getCurrentOtp($secret),
            ])
            ->assertOk()
            ->assertJsonPath('job_id', 'totp-confirmed-delete-all');
    }

    public function testScopedApiKeyCanDeleteAllWithoutAnInteractivePassword(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $key = ApiKey::factory()->for($user)->create([
            'key_type' => ApiKey::TYPE_ACCOUNT,
        ]);
        $this->mock(ElytraJobService::class)
            ->expects('submitJob')
            ->once()
            ->andReturn(['job_id' => 'api-key-delete-all']);

        $this->withHeader('Authorization', 'Bearer ' . $key->identifier . decrypt($key->token))
            ->deleteJson($this->link($server, '/backups/delete-all'))
            ->assertOk()
            ->assertJsonPath('job_id', 'api-key-delete-all');
    }

    public function testBulkDeleteCannotBypassALockedBackup(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'is_locked' => true,
        ]);
        $this->mock(ElytraJobService::class)->expects('submitJob')->never();

        $this->actingAs($user)
            ->postJson($this->link($server, '/backups/bulk-delete'), [
                'backup_uuids' => [$backup->uuid],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error', 'Cannot delete locked backups: ' . $backup->name);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('methodDataProvider')]
    public function testAccessToAServersBackupIsRestrictedProperly(string $method, string $endpoint)
    {
        // The API $user is the owner of $server1.
        [$user, $server1] = $this->generateTestAccount();
        // Will be a subuser of $server2.
        $server2 = $this->createServerModel();
        // And as no access to $server3.
        $server3 = $this->createServerModel();

        // Set the API $user as a subuser of server 2, but with no permissions
        // to do anything with the backups for that server.
        Subuser::factory()->create(['server_id' => $server2->id, 'user_id' => $user->id]);

        $backup1 = Backup::factory()->create(['server_id' => $server1->id, 'completed_at' => CarbonImmutable::now()]);
        $backup2 = Backup::factory()->create(['server_id' => $server2->id, 'completed_at' => CarbonImmutable::now()]);
        $backup3 = Backup::factory()->create(['server_id' => $server3->id, 'completed_at' => CarbonImmutable::now()]);

        // The download and delete endpoints talk to external services (signed URL
        // generation and the Elytra job backend respectively). Mock them so the
        // valid call exercises the authorization logic without a real backend.
        if ($endpoint === '/download') {
            $this->mock(DownloadLinkService::class)->expects('handle')->andReturn('https://example.com/download');
        } elseif ($endpoint === '/download/files') {
            $this->mock(DownloadLinkService::class)->expects('handleFiles')->andReturn('https://example.com/download/files');
        } elseif ($method === 'DELETE') {
            $this->mock(ElytraJobService::class)->expects('submitJob')->andReturn(['job_id' => 'test-job']);
        }

        // This is the only valid call for this test, accessing the backup for the same
        // server that the API user is the owner of.
        $this->actingAs($user)->json($method, $this->link($server1, '/backups/' . $backup1->uuid . $endpoint))
            ->assertStatus(200);

        // This request fails because the backup is valid for that server but the user
        // making the request is not authorized to perform that action.
        $this->actingAs($user)->json($method, $this->link($server2, '/backups/' . $backup2->uuid . $endpoint))->assertForbidden();

        // Both of these should report a 404 error due to the backup being linked to
        // servers that are not the same as the server in the request, or are assigned
        // to a server for which the user making the request has no access to.
        $this->actingAs($user)->json($method, $this->link($server1, '/backups/' . $backup2->uuid . $endpoint))->assertNotFound();
        $this->actingAs($user)->json($method, $this->link($server1, '/backups/' . $backup3->uuid . $endpoint))->assertNotFound();
        $this->actingAs($user)->json($method, $this->link($server2, '/backups/' . $backup3->uuid . $endpoint))->assertNotFound();
        $this->actingAs($user)->json($method, $this->link($server3, '/backups/' . $backup3->uuid . $endpoint))->assertNotFound();
    }

    public static function methodDataProvider(): array
    {
        return [
            ['GET', ''],
            ['GET', '/download'],
            ['GET', '/download/files'],
            ['DELETE', ''],
        ];
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Integration\Api\Client\Server\Backup;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\Event;
use Pterodactyl\Events\ActivityLogged;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Services\Backups\DownloadLinkService;
use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class BackupAuthorizationTest extends ClientApiIntegrationTestCase
{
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
            ['DELETE', ''],
        ];
    }
}

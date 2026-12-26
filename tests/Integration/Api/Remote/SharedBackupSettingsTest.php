<?php

namespace Pterodactyl\Tests\Integration\Api\Remote;

use Illuminate\Support\Str;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Setting;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class SharedBackupSettingsTest extends IntegrationTestCase
{
    public function testScheduledChecksOnlyReceiveRepositoriesWithSuccessfulBackups(): void
    {
        [, $server] = $this->generateTestAccount();
        $node = $server->node;
        $this->withHeader('Authorization', 'Bearer ' . $node->daemon_token_id . '.' . decrypt($node->daemon_token));
        $path = "/api/remote/servers/{$server->uuid}/rustic-config?scheduled_integrity=1&type=";
        $this->getJson($path . 'local')->assertOk()->assertJsonPath('repository_path', '');

        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_LOCAL,
            'is_successful' => false,
        ]);
        $this->getJson($path . 'local')->assertOk()->assertJsonPath('repository_path', '');
        $backup->forceFill(['is_successful' => true, 'completed_at' => now()])->save();
        $node->forceFill(['backupDisk' => Backup::ADAPTER_RUSTIC_S3])->save();
        $this->getJson($path . 'local')->assertOk()->assertJsonPath('repository_path', "/var/lib/pterodactyl/rustic-repos/{$server->uuid}");
        $this->getJson($path . 's3')->assertOk()->assertJsonMissingPath('s3_credentials');
        $backup->delete();
        $this->getJson($path . 'local')->assertOk()->assertJsonPath('repository_path', '');
    }

    public function testLocalMountNegotiationPreservesOlderNodesAndCustomPaths(): void
    {
        [, $server] = $this->generateTestAccount();
        $node = $server->node;
        $this->withHeader('Authorization', 'Bearer ' . $node->daemon_token_id . '.' . decrypt($node->daemon_token));
        $path = "/api/remote/servers/{$server->uuid}/rustic-config?type=local";
        $this->getJson($path)->assertOk()->assertJsonPath('repository_path', "/var/lib/pterodactyl/rustic-repos/{$server->uuid}");
        $this->getJson($path . '&local_layout=elytra')->assertOk()
            ->assertJsonPath('repository_path', "/var/lib/elytra/rustic-repos/{$server->uuid}");

        $custom = '/mnt/' . Str::random(12);
        config(['backups.disks.rustic_local.repository_base_path' => $custom]);
        $this->getJson($path)->assertOk()->assertJsonPath('repository_path', "{$custom}/{$server->uuid}");
    }

    public function testSharedCredentialsAreProtectedAndNeverMixedWithEnvironmentSettings(): void
    {
        [$admin, $server] = $this->generateTestAccount();
        $admin->forceFill(['root_admin' => true])->save();
        $settings = [
            'bucket' => strtolower(Str::random(20)),
            'region' => strtolower(Str::random(8)),
            'prefix' => Str::random(12),
            'access_key_id' => Str::random(20),
            'secret' => Str::random(40),
        ];
        $url = route('admin.settings.backups');
        $this->actingAs($admin)->patchJson($url, $settings)->assertRedirect($url);
        $stored = Setting::where('key', 'settings::backups:s3')->firstOrFail();
        $this->assertStringNotContainsString($settings['secret'], $stored->value);

        $node = $server->node;
        $node->forceFill(['backupDisk' => Backup::ADAPTER_RUSTIC_S3])->save();
        $this->patchJson($url, ['bucket' => strtolower(Str::random(20))] + $settings)
            ->assertUnprocessable()->assertJsonPath('errors.0.meta.source_field', 'bucket');

        $this->withHeader('Authorization', 'Bearer ' . $node->daemon_token_id . '.' . decrypt($node->daemon_token));
        $path = "/api/remote/servers/{$server->uuid}/rustic-config?type=s3";
        $this->getJson($path)->assertOk()
            ->assertJsonPath('repository_path', "{$settings['bucket']}/{$settings['prefix']}/{$server->uuid}")
            ->assertJsonPath('s3_credentials.secret_access_key', $settings['secret']);

        config(['backups.disks.rustic_s3.bucket' => strtolower(Str::random(20))]);
        $this->getJson($path)->assertStatus(400)->assertDontSee($settings['secret']);
    }
}

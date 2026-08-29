<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Api\Remote;

use Pterodactyl\Models\Server;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Http\Controllers\Api\Remote\RusticConfigController;

class RusticConfigControllerTest extends TestCase
{
    public function testS3ConfigurationPreservesCustomPrefixAndTemporaryCredentials(): void
    {
        config()->set('backups.disks.rustic_s3', [
            'bucket' => 'production-backups',
            'prefix' => 'customer/custom-prefix/',
            'key' => 'temporary-access-key',
            'secret' => 'temporary-secret-key',
            'session_token' => 'temporary-session-token',
            'region' => 'eu-west-2',
            'endpoint' => 'https://s3.example.test',
            'force_path_style' => true,
        ]);

        $server = new Server(['uuid' => '5109824c-7d9e-456d-83c7-7c7b5c0b0822']);
        $controller = new RusticConfigController();

        $path = new \ReflectionMethod($controller, 'getRepositoryPath');
        $this->assertSame(
            'production-backups/customer/custom-prefix/5109824c-7d9e-456d-83c7-7c7b5c0b0822',
            $path->invoke($controller, $server, 's3')
        );

        $credentials = new \ReflectionMethod($controller, 'getS3Credentials');
        $this->assertSame([
            'access_key_id' => 'temporary-access-key',
            'secret_access_key' => 'temporary-secret-key',
            'session_token' => 'temporary-session-token',
            'region' => 'eu-west-2',
            'bucket' => 'production-backups',
            'endpoint' => 'https://s3.example.test',
            'force_path_style' => true,
            'disable_ssl' => false,
            'ca_cert_path' => '',
        ], $credentials->invoke($controller, $server));
    }
}

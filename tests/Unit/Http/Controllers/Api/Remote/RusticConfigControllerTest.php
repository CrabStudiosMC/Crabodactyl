<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Api\Remote;

use Pterodactyl\Models\Server;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Models\Daemons\Elytra;
use Pterodactyl\Http\Controllers\Api\Remote\RusticConfigController;

class RusticConfigControllerTest extends TestCase
{
    public function testGeneratedElytraConfigurationUsesRepositoryBasePathAndMaintenanceTimeouts(): void
    {
        config()->set('backups.disks.rustic_local', [
            'binary_path' => '/usr/local/bin/rustic',
            'repository_base_path' => '/mnt/backup-repositories',
            'prune_timeout' => 14400,
            'prune_cleanup_timeout' => 1800,
            'delete_all_timeout' => 43200,
            'integrity_check_timeout' => 28800,
        ]);
        config()->set('backups.disks.rustic_s3', []);

        $daemon = new Elytra();
        $method = new \ReflectionMethod($daemon, 'getBackupConfiguration');
        $configuration = $method->invoke($daemon);

        $this->assertSame('/mnt/backup-repositories', $configuration['local']['repository_path']);
        $this->assertSame(14400, $configuration['prune_timeout']);
        $this->assertSame(1800, $configuration['prune_cleanup_timeout']);
        $this->assertSame(43200, $configuration['delete_all_timeout']);
        $this->assertSame(28800, $configuration['integrity_check_timeout']);
        $this->assertSame('', $configuration['s3']['read_endpoint']);
    }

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
            'read_endpoint' => 'https://backup-storage.example.test',
            'force_path_style' => true,
        ]);

        $server = (new Server())->forceFill(['uuid' => '5109824c-7d9e-456d-83c7-7c7b5c0b0822']);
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
            'read_endpoint' => 'https://backup-storage.example.test',
            'force_path_style' => true,
            'disable_ssl' => false,
            'ca_cert_path' => '',
        ], $credentials->invoke($controller, $server));

        $daemon = new Elytra();
        $configuration = new \ReflectionMethod($daemon, 'getBackupConfiguration');
        $s3 = $configuration->invoke($daemon)['s3'];

        $this->assertSame('https://s3.example.test', $s3['endpoint']);
        $this->assertSame('https://backup-storage.example.test', $s3['read_endpoint']);
    }

    public function testS3CredentialsWithoutReadEndpointKeepUsingTheOrigin(): void
    {
        config()->set('backups.disks.rustic_s3', [
            'bucket' => 'production-backups',
            'endpoint' => 'https://s3.example.test',
        ]);

        $server = new Server();
        $controller = new RusticConfigController();
        $credentials = new \ReflectionMethod($controller, 'getS3Credentials');
        $configuration = $credentials->invoke($controller, $server);

        $this->assertSame('https://s3.example.test', $configuration['endpoint']);
        $this->assertSame('', $configuration['read_endpoint']);
    }
}

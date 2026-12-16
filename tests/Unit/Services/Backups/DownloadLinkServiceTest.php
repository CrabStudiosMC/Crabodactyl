<?php

namespace Pterodactyl\Tests\Unit\Services\Backups;

use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Tests\TestCase;
use Illuminate\Support\Facades\Crypt;
use Pterodactyl\Services\Nodes\NodeJWTService;
use Pterodactyl\Services\Backups\DownloadLinkService;

class DownloadLinkServiceTest extends TestCase
{
    public function testDownloadUrlUsesBrowserFacingNodeAddressAndContainsScopedClaims(): void
    {
        [$backup, $user] = $this->makeBackup();

        $url = app(DownloadLinkService::class)->handle($backup, $user);
        $parts = parse_url($url);

        $this->assertSame('https', $parts['scheme']);
        $this->assertSame('public-node.example.test', $parts['host']);
        $this->assertSame(8443, $parts['port']);
        $this->assertSame('/download/backup', $parts['path']);
        $this->assertStringNotContainsString('internal-node.example.test', $url);

        parse_str($parts['query'], $query);
        $claims = $this->decodeJwtClaims($query['token']);

        $this->assertSame($backup->uuid, $claims['backup_uuid']);
        $this->assertSame($backup->server->uuid, $claims['server_uuid']);
        $this->assertSame(Backup::ADAPTER_RUSTIC_S3, $claims['backup_disk']);
        $this->assertSame('s3', $claims['repository_type']);
        $this->assertSame($backup->snapshot_id, $claims['snapshot_id']);
        $this->assertSame(NodeJWTService::SCOPE_BACKUP_DOWNLOAD, $claims['scope']);
        $this->assertSame($user->uuid, $claims['user_uuid']);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('downloadFilesCompatibilityProvider')]
    public function testSelectiveDownloadUrlUsesDedicatedPathScopeAndCompatibleSnapshotIdentifiers(
        string $disk,
        string $snapshotId,
        string $repositoryType,
    ): void {
        [$backup, $user] = $this->makeBackup([
            'disk' => $disk,
            'snapshot_id' => $snapshotId,
        ]);

        $paths = [Str::random() . '/' . Str::random(), Str::random()];
        $url = app(DownloadLinkService::class)->handleFiles($backup, $user, $paths, false);
        $parts = parse_url($url);

        $this->assertSame('https', $parts['scheme']);
        $this->assertSame('public-node.example.test', $parts['host']);
        $this->assertSame(8443, $parts['port']);
        $this->assertSame('/download/backup/files', $parts['path']);
        $this->assertStringNotContainsString('internal-node.example.test', $url);

        parse_str($parts['query'], $query);
        $claims = $this->decodeJwtClaims($query['token']);

        $this->assertSame($backup->uuid, $claims['backup_uuid']);
        $this->assertSame($backup->server->uuid, $claims['server_uuid']);
        $this->assertSame($disk, $claims['backup_disk']);
        $this->assertSame($repositoryType, $claims['repository_type']);
        $this->assertSame($snapshotId, $claims['snapshot_id']);
        $this->assertSame($paths, $claims['snapshot_paths']);
        $this->assertFalse($claims['browse']);
        $this->assertSame(NodeJWTService::SCOPE_BACKUP_FILES, $claims['scope']);
        $this->assertSame($user->uuid, $claims['user_uuid']);
    }

    public static function downloadFilesCompatibilityProvider(): array
    {
        return [
            'Rustic S3 full hash' => [Backup::ADAPTER_RUSTIC_S3, str_repeat('b', 64), 's3'],
            'Rustic local short hash' => [Backup::ADAPTER_RUSTIC_LOCAL, 'abcdef12', 'local'],
            'historical canonical backup UUID' => [
                Backup::ADAPTER_RUSTIC_S3,
                '08b22592-7a66-4db4-aabd-37f508ea2b78',
                's3',
            ],
        ];
    }

    public function testFailedBackupCannotBeBrowsed(): void
    {
        [$backup, $user] = $this->makeBackup(['is_successful' => false]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Cannot download a failed backup.');

        app(DownloadLinkService::class)->handleFiles($backup, $user, [''], true);
    }

    public function testBackupWithoutSnapshotCannotBeBrowsed(): void
    {
        [$backup, $user] = $this->makeBackup(['snapshot_id' => null]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Rustic backup cannot be downloaded: missing snapshot ID.');

        app(DownloadLinkService::class)->handleFiles($backup, $user, [''], true);
    }

    public function testIncompleteBackupCannotBeBrowsed(): void
    {
        [$backup, $user] = $this->makeBackup(['completed_at' => null]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Cannot download backup that is still in progress.');

        app(DownloadLinkService::class)->handleFiles($backup, $user, [''], true);
    }

    public function testNonRusticBackupCannotBeBrowsed(): void
    {
        [$backup, $user] = $this->makeBackup(['disk' => 's3']);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Only Rustic backups support file downloads.');

        app(DownloadLinkService::class)->handleFiles($backup, $user, [''], true);
    }

    public function testFailedBackupCannotBeDownloaded(): void
    {
        [$backup, $user] = $this->makeBackup(['is_successful' => false]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Cannot download a failed backup.');

        app(DownloadLinkService::class)->handle($backup, $user);
    }

    public function testIncompleteBackupCannotBeDownloaded(): void
    {
        [$backup, $user] = $this->makeBackup(['completed_at' => null]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Cannot download backup that is still in progress.');

        app(DownloadLinkService::class)->handle($backup, $user);
    }

    public function testRusticBackupRequiresAValidSnapshotId(): void
    {
        [$backup, $user] = $this->makeBackup(['snapshot_id' => 'not-a-snapshot']);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Rustic backup has invalid snapshot ID format.');

        app(DownloadLinkService::class)->handle($backup, $user);
    }

    public function testHistoricalCanonicalBackupUuidCanBeUsedAsSnapshotIdentifier(): void
    {
        $legacyIdentifier = '08b22592-7a66-4db4-aabd-37f508ea2b78';
        [$backup, $user] = $this->makeBackup(['snapshot_id' => $legacyIdentifier]);

        $url = app(DownloadLinkService::class)->handle($backup, $user);
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        $this->assertSame($legacyIdentifier, $this->decodeJwtClaims($query['token'])['snapshot_id']);
    }

    public function testNonCanonicalBackupUuidCannotBeUsedAsSnapshotIdentifier(): void
    {
        [$backup, $user] = $this->makeBackup([
            'snapshot_id' => '08B22592-7A66-4DB4-AABD-37F508EA2B78',
        ]);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Rustic backup has invalid snapshot ID format.');

        app(DownloadLinkService::class)->handle($backup, $user);
    }

    /**
     * @return array{Backup, User}
     */
    private function makeBackup(array $attributes = []): array
    {
        $node = new Node([
            'fqdn' => 'public-node.example.test',
            'internal_fqdn' => 'internal-node.example.test',
            'use_separate_fqdns' => true,
            'scheme' => 'https',
            'daemonListen' => 8443,
            'daemon_token' => Crypt::encrypt(str_repeat('a', Node::DAEMON_TOKEN_LENGTH)),
        ]);

        $server = new Server(['uuid' => '290f6ba0-a267-4a5f-91ea-f5331859c224']);
        $server->setRelation('node', $node);

        $backup = new Backup(array_merge([
            'uuid' => '08b22592-7a66-4db4-aabd-37f508ea2b78',
            'name' => 'Production backup',
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'is_successful' => true,
            'completed_at' => CarbonImmutable::now(),
            'snapshot_id' => str_repeat('b', 64),
        ], $attributes));
        $backup->setRelation('server', $server);

        $user = new User();
        $user->forceFill([
            'uuid' => '920b1249-aa21-4a7c-a787-25d56cf1b3d3',
        ]);
        $user->id = 42;

        return [$backup, $user];
    }

    private function decodeJwtClaims(string $token): array
    {
        $segments = explode('.', $token);
        $payload = strtr($segments[1], '-_', '+/');
        $payload .= str_repeat('=', (4 - strlen($payload) % 4) % 4);

        return json_decode(base64_decode($payload, true), true, flags: JSON_THROW_ON_ERROR);
    }
}

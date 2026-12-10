<?php

namespace Pterodactyl\Tests\Unit\Repositories\Daemon;

use GuzzleHttp\Client;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use GuzzleHttp\Exception\ClientException;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

class DaemonFileSearchTest extends TestCase
{
    public function testSearchRunsOnceOnNodeAndPreservesLimitsAndLiteralParameters(): void
    {
        $result = [
            'results' => [['path' => '/config.yml', 'name' => 'config.yml', 'is_file' => true, 'line' => 3, 'preview' => 'value=1']],
            'truncated' => true,
            'reason' => 'bytes',
            'scanned_entries' => 1000,
            'scanned_files' => 100,
            'skipped_files' => 15,
            'skipped_directories' => 2,
            'bytes_read' => 67108864,
        ];
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('get')
            ->with('/api/servers/server-uuid/files/search', [
                'query' => [
                    'directory' => '/space %2F\\name /',
                    'query' => ' value=1 ',
                    'mode' => 'content',
                    'case_sensitive' => '1',
                ],
                'timeout' => 12,
            ])->willReturn(new Response(200, [], json_encode($result)));

        $this->assertSame($result, $this->repository($client)->search('/space %2F\\name /', ' value=1 ', 'content', true));
    }

    public function testDefaultSearchUsesNameMode(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('get')->with('/api/servers/server-uuid/files/search', [
            'query' => ['directory' => '/', 'query' => 'config', 'mode' => 'name', 'case_sensitive' => '0'],
            'timeout' => 12,
        ])->willReturn(new Response(200, [], '{"results":[]}'));

        $this->assertSame(['results' => []], $this->repository($client)->search('/', 'config'));
    }

    public function testOlderDaemonShowsUpdateRequirement(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('get')->willThrowException(
            new ClientException('Unsupported route', new Request('GET', '/files/search'), new Response(404, [], '404 page not found'))
        );

        try {
            $this->repository($client)->search('/', 'config');
            $this->fail('An older daemon did not show the update requirement.');
        } catch (HttpException $exception) {
            $this->assertSame(503, $exception->getStatusCode());
            $this->assertStringContainsString('updated Elytra daemon', $exception->getMessage());
        }
    }

    public function testBusySearchPreservesActionableError(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('get')->willThrowException(
            new ClientException('Busy', new Request('GET', '/files/search'), new Response(409, [], '{"error":"A file search is already running. Please try again shortly"}'))
        );

        try {
            $this->repository($client)->search('/', 'config');
            $this->fail('A busy node was accepted.');
        } catch (DaemonConnectionException $exception) {
            $this->assertSame(409, $exception->getStatusCode());
            $this->assertStringContainsString('already running', $exception->getMessage());
        }
    }

    public function testMissingServerDoesNotClaimDaemonUpdateIsRequired(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('get')->willThrowException(
            new ClientException('Missing server', new Request('GET', '/files/search'), new Response(404, [], '{"error":"Server not found"}'))
        );

        $this->expectException(DaemonConnectionException::class);
        $this->expectExceptionMessage('Server not found');
        $this->repository($client)->search('/', 'config');
    }

    private function repository(Client $client): DaemonFileRepository
    {
        $repository = $this->getStubBuilder(DaemonFileRepository::class)->disableOriginalConstructor()->onlyMethods(['getHttpClient'])->getStub();
        $repository->method('getHttpClient')->willReturn($client);
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $server->uuid = 'server-uuid';
        (new \ReflectionProperty(DaemonFileRepository::class, 'server'))->setValue($repository, $server);

        return $repository;
    }
}

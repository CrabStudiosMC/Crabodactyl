<?php

namespace Pterodactyl\Tests\Unit\Repositories\Daemon;

use GuzzleHttp\Client;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use GuzzleHttp\Exception\ClientException;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

class DaemonFileWriteTest extends TestCase
{
    #[DataProvider('writeModes')]
    public function testWriteModeUsesDedicatedDaemonRoute(string $mode): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('post')
            ->with('/api/servers/server-uuid/files/write/' . $mode, [
                'query' => ['file' => '/space %2F\\file.txt '],
                'body' => "# preserved\r\nvalue=1\r\n",
            ])->willReturn(new Response(204));
        $repository = $this->repository($client);
        $this->assertSame(204, $repository->putContent('/space %2F\\file.txt ', "# preserved\r\nvalue=1\r\n", $mode)->getStatusCode());
    }

    public static function writeModes(): array
    {
        return [['create'], ['update'], ['upsert']];
    }

    public function testDefaultWriteUsesUpsert(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('post')->with('/api/servers/server-uuid/files/write/upsert')->willReturn(new Response(204));
        $this->repository($client)->putContent('/eula.txt', 'eula=true');
    }

    public function testOlderDaemonCannotFallBackToAnUnsafeWrite(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('post')->with('/api/servers/server-uuid/files/write/create')->willThrowException(
            new ClientException('Unsupported route', new Request('POST', '/files/write/create'), new Response(404, [], '{"error":"Not found"}'))
        );
        try {
            $this->repository($client)->putContent('/config.txt', 'contents', 'create');
            $this->fail('An older daemon was accepted.');
        } catch (DaemonConnectionException $exception) {
            $this->assertSame(404, $exception->getStatusCode());
        }
    }

    public function testInvalidModeNeverReachesDaemon(): void
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->never())->method('post');
        $this->expectException(\InvalidArgumentException::class);
        $this->repository($client)->putContent('/config.txt', 'contents', '../write');
    }

    private function repository(Client $client): DaemonFileRepository
    {
        $repository = $this->getMockBuilder(DaemonFileRepository::class)->disableOriginalConstructor()->onlyMethods(['getHttpClient'])->getMock();
        $repository->method('getHttpClient')->willReturn($client);
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $server->uuid = 'server-uuid';
        (new \ReflectionProperty(DaemonFileRepository::class, 'server'))->setValue($repository, $server);

        return $repository;
    }
}

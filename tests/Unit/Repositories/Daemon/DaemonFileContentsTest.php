<?php

namespace Pterodactyl\Tests\Unit\Repositories\Daemon;

use GuzzleHttp\Client;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\Psr7\PumpStream;
use Pterodactyl\Models\Server;
use Psr\Http\Message\RequestInterface;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Pterodactyl\Exceptions\Http\Server\FileSizeTooLargeException;

class DaemonFileContentsTest extends TestCase
{
    public function testItAcceptsAFileAtTheLimit(): void
    {
        $this->assertSame('text', $this->repository(new Response(200, ['Content-Length' => '4'], 'text'))->getContent('/file.txt', 4));
    }

    public function testItRejectsOversizedContentBeforeReadingAnyBytes(): void
    {
        $body = new PumpStream(fn () => $this->fail('The response body was read.'));

        $this->expectException(FileSizeTooLargeException::class);
        $this->repository(new Response(200, ['Content-Length' => '5'], $body))->getContent('/file.txt', 4);
    }

    public function testItBoundsTheReadWhenContentLengthIsMissing(): void
    {
        $body = new PumpStream(function (int $length): string {
            $this->assertSame(5, $length);

            return 'text!';
        });

        $this->expectException(FileSizeTooLargeException::class);
        $this->repository(new Response(200, [], $body))->getContent('/file.txt', 4);
    }

    private function repository(Response $response): DaemonFileRepository
    {
        $client = $this->createMock(Client::class);
        $client->expects($this->once())->method('send')->willReturnCallback(function (RequestInterface $request, array $options) use ($response) {
            $this->assertSame('/api/servers/server-uuid/files/contents', $request->getUri()->getPath());
            $this->assertTrue($options['stream']);

            return $response;
        });

        $repository = $this->getStubBuilder(DaemonFileRepository::class)->disableOriginalConstructor()->onlyMethods(['getHttpClient'])->getStub();
        $repository->method('getHttpClient')->willReturn($client);
        $server = new Server();
        $server->uuid = 'server-uuid';
        (new \ReflectionProperty(DaemonFileRepository::class, 'server'))->setValue($repository, $server);

        return $repository;
    }
}

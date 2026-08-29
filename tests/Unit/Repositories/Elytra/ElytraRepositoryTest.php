<?php

namespace Pterodactyl\Tests\Unit\Repositories\Elytra;

use Mockery as m;
use GuzzleHttp\Client;
use GuzzleHttp\Middleware;
use GuzzleHttp\HandlerStack;
use Pterodactyl\Models\Node;
use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Server;
use Pterodactyl\Tests\TestCase;
use GuzzleHttp\Handler\MockHandler;
use Illuminate\Contracts\Foundation\Application;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

class ElytraRepositoryTest extends TestCase
{
    public function testDurableJobUsesOnlyTheV2IdempotentRouteAndExactPayload(): void
    {
        $requestId = 'dc8041b5-677f-48a3-8828-e1c163f18052';
        $daemonJobId = 'daemon-job-id';
        [$repository, $getHistory] = $this->repositoryWithResponses([
            new Response(202, ['Content-Type' => 'application/json'], json_encode([
                'job_id' => $daemonJobId,
                'status' => 'pending',
                'request_id' => $requestId,
            ], JSON_THROW_ON_ERROR)),
        ]);

        $result = $repository->createJob('backup_delete_all', ['backups' => []], $requestId);
        $history = $getHistory();

        $this->assertSame($daemonJobId, $result['job_id']);
        $this->assertCount(1, $history);
        $this->assertSame('POST', $history[0]['request']->getMethod());
        $this->assertSame(
            '/api/v2/servers/5109824c-7d9e-456d-83c7-7c7b5c0b0822/jobs',
            $history[0]['request']->getUri()->getPath(),
        );
        $this->assertSame([
            'job_type' => 'backup_delete_all',
            'job_data' => ['backups' => []],
            'request_id' => $requestId,
        ], json_decode((string) $history[0]['request']->getBody(), true, flags: JSON_THROW_ON_ERROR));
    }

    public function testOldDaemonNotFoundDoesNotFallBackToTheLegacySideEffectingRoute(): void
    {
        [$repository, $getHistory] = $this->repositoryWithResponses([
            new Response(404, ['Content-Type' => 'application/json'], '{"error":"not found"}'),
        ]);

        try {
            $repository->createJob('backup_restore', ['backup_uuid' => 'backup-id'], '40f09fc4-f5ce-4633-870b-047896feeba7');
            $this->fail('An old daemon unexpectedly accepted the durable route.');
        } catch (DaemonConnectionException $exception) {
            $this->assertSame(404, $exception->getStatusCode());
        }

        $history = $getHistory();
        $this->assertCount(1, $history);
        $this->assertSame(
            '/api/v2/servers/5109824c-7d9e-456d-83c7-7c7b5c0b0822/jobs',
            $history[0]['request']->getUri()->getPath(),
        );
    }

    public function testDurableResponseMustEchoTheExactRequestIdentity(): void
    {
        [$repository, $getHistory] = $this->repositoryWithResponses([
            new Response(202, ['Content-Type' => 'application/json'], '{"job_id":"daemon-job-id"}'),
        ]);

        $this->expectException(\UnexpectedValueException::class);
        $this->expectExceptionMessage('mismatched job request ID');

        try {
            $repository->createJob('backup_create', [], 'e3b365f5-4a75-4f53-93b8-8418ea0c70f5');
        } finally {
            $this->assertCount(1, $getHistory());
        }
    }

    /**
     * @return array{ElytraRepository, \Closure(): array}
     */
    private function repositoryWithResponses(array $responses): array
    {
        $history = [];
        $stack = HandlerStack::create(new MockHandler($responses));
        $stack->push(Middleware::history($history));
        $client = new Client(['handler' => $stack]);

        $repository = m::mock(ElytraRepository::class, [m::mock(Application::class)])->makePartial();
        $repository->allows('getHttpClient')->andReturn($client);

        $server = new Server(['uuid' => '5109824c-7d9e-456d-83c7-7c7b5c0b0822']);
        $server->setRelation('node', new Node());
        $repository->setServer($server);

        return [$repository, function () use (&$history): array {
            return $history;
        }];
    }
}

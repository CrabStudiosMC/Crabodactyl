<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Repositories\Elytra;

use GuzzleHttp\Client;
use Pterodactyl\Models\Node;
use Webmozart\Assert\Assert;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Psr\Http\Message\ResponseInterface;
use GuzzleHttp\Exception\TransferException;
use Illuminate\Contracts\Foundation\Application;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

/**
 * Repository for communicating with the Elytra daemon
 * Repository for communicating with the Elytra daemon.
 */
class ElytraRepository
{
    protected ?Server $server;
    protected ?Node $node;

    public function __construct(protected Application $app)
    {
    }

    /**
     * Set the server model this request is stemming from.
     */
    public function setServer(Server $server): self
    {
        $this->server = $server;
        $this->setNode($this->server->node);

        return $this;
    }

    /**
     * Set the node model this request is stemming from.
     */
    public function setNode(Node $node): self
    {
        $this->node = $node;

        return $this;
    }

    /**
     * Return an instance of the Guzzle HTTP Client to be used for requests.
     */
    public function getHttpClient(array $headers = []): Client
    {
        Assert::isInstanceOf($this->node, Node::class);

        return new Client([
            'verify' => true,
            'base_uri' => $this->node->getConnectionAddress(),
            'timeout' => config('pterodactyl.guzzle.timeout'),
            'connect_timeout' => config('pterodactyl.guzzle.connect_timeout'),
            'headers' => array_merge($headers, [
                'Authorization' => 'Bearer ' . $this->node->getDecryptedKey(),
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
            ]),
        ]);
    }

    /**
     * Create a durable job on Elytra. This intentionally uses a versioned route which cannot be
     * matched by daemons that predate request-ID idempotency. Never fall back to the legacy route:
     * an old daemon may already have performed a destructive side effect before a response is lost.
     *
     * @throws DaemonConnectionException
     */
    public function createJob(string $jobType, array $jobData, string $requestId): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        try {
            $response = $this->getHttpClient()->post(
                sprintf('/api/v2/servers/%s/jobs', $this->server->uuid),
                [
                    'timeout' => 30,
                    'json' => [
                        'job_type' => $jobType,
                        'job_data' => $jobData,
                        'request_id' => $requestId,
                    ],
                ]
            );

            if ($response->getStatusCode() !== 202) {
                throw new \UnexpectedValueException('Unexpected status returned for Elytra job creation.');
            }

            $data = json_decode($response->getBody()->getContents(), true);
            if (!is_array($data)) {
                throw new \UnexpectedValueException('Invalid job creation response from Elytra.');
            }

            if (!isset($data['request_id']) || !is_string($data['request_id']) || !hash_equals($requestId, $data['request_id'])) {
                throw new \UnexpectedValueException('Elytra returned a mismatched job request ID.');
            }
            if (!isset($data['job_id']) || !is_string($data['job_id']) || $data['job_id'] === '') {
                throw new \UnexpectedValueException('No job ID returned from Elytra.');
            }

            return $data;
        } catch (TransferException $exception) {
            throw new DaemonConnectionException($exception);
        }
    }

    /**
     * Gets the current status of a job from Elytra.
     *
     * @throws DaemonConnectionException
     */
    public function getJobStatus(string $jobId): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        try {
            $response = $this->getHttpClient()->get(
                sprintf('/api/servers/%s/jobs/%s', $this->server->uuid, $jobId),
                ['timeout' => 5]
            );

            return json_decode($response->getBody()->getContents(), true);
        } catch (TransferException $exception) {
            throw new DaemonConnectionException($exception);
        }
    }

    /**
     * Cancels a running job on Elytra.
     *
     * @throws DaemonConnectionException
     */
    public function cancelJob(string $jobId): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        try {
            $response = $this->getHttpClient()->delete(
                sprintf('/api/servers/%s/jobs/%s', $this->server->uuid, $jobId),
                ['timeout' => 5]
            );

            return json_decode($response->getBody()->getContents(), true);
        } catch (TransferException $exception) {
            throw new DaemonConnectionException($exception);
        }
    }

    /**
     * Asks the daemon to run a rustic integrity check against the server's backup repositories.
     *
     * @throws DaemonConnectionException
     */
    public function triggerIntegrityCheck(string $mode = 'index'): ResponseInterface
    {
        Assert::isInstanceOf($this->server, Server::class);

        try {
            return $this->getHttpClient()->post(
                sprintf('/api/servers/%s/backup/integrity-check', $this->server->uuid),
                ['json' => ['mode' => $mode]]
            );
        } catch (TransferException $exception) {
            throw new DaemonConnectionException($exception);
        }
    }

    /**
     * Update job status on Elytra.
     *
     * @throws DaemonConnectionException
     */
    public function updateJob(string $jobId, string $status, int $progress = 0, string $message = '', ?array $result = null): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        try {
            $data = [
                'status' => $status,
                'progress' => $progress,
                'message' => $message,
            ];

            if ($result !== null) {
                $data['result'] = $result;
            }

            $response = $this->getHttpClient()->put(
                sprintf('/api/servers/%s/jobs/%s', $this->server->uuid, $jobId),
                ['timeout' => 5, 'json' => $data]
            );

            return json_decode($response->getBody()->getContents(), true);
        } catch (TransferException $exception) {
            throw new DaemonConnectionException($exception);
        }
    }
}

<?php

namespace Pterodactyl\Services\Eggs;

use Pterodactyl\Models\Egg;
use Pterodactyl\Models\EggUpstream;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Client\ConnectionException;
use Symfony\Component\HttpClient\NoPrivateNetworkHttpClient;
use Symfony\Contracts\HttpClient\Exception\TransportExceptionInterface;

class EggUpstreamSource
{
    public function __construct(private EggParserService $parser, private NoPrivateNetworkHttpClient $client)
    {
    }

    public function validateUrl(string $url): void
    {
        $parts = parse_url($url);
        if (!filter_var($url, FILTER_VALIDATE_URL) || !in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)
            || isset($parts['user']) || isset($parts['fragment'])) {
            throw ValidationException::withMessages(['update_url' => 'Enter a direct HTTP or HTTPS URL without credentials or a fragment.']);
        }
    }

    public function download(string $url): string
    {
        $this->validateUrl($url);

        try {
            $response = $this->client->request('GET', $url, [
                'max_redirects' => 0,
                'max_connect_duration' => 3,
                'max_duration' => 10,
                'no_proxy' => '*',
                'buffer' => false,
                'headers' => ['Accept-Encoding' => 'identity'],
            ]);
            $status = $response->getStatusCode();
            if ($status !== 200) {
                throw ValidationException::withMessages(['update_url' => "The source returned HTTP {$status}. Check the direct URL."]);
            }

            $body = '';
            foreach ($this->client->stream($response) as $chunk) {
                $body .= $chunk->getContent();
                if (strlen($body) > EggParserService::MAX_BYTES) {
                    throw new \LengthException();
                }
            }

            return $body;
        } catch (TransportExceptionInterface|\InvalidArgumentException) {
            throw new ConnectionException('Could not reach the egg source.');
        } finally {
            if (isset($response)) {
                $response->cancel();
            }
        }
    }

    public function fetch(string $url): array
    {
        $parsed = $this->parser->parse($this->download($url));
        $egg = $this->parser->fillFromParsed(new Egg(), $parsed);
        $fields = EggUpstream::definition($egg);
        foreach (['icon', 'tags'] as $field) {
            if ($fields[$field] === null) {
                unset($fields[$field]);
            }
        }

        return $fields + ['variables' => array_column($parsed['variables'], null, 'env_variable')];
    }
}

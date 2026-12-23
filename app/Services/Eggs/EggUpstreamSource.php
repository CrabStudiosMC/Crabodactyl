<?php

namespace Pterodactyl\Services\Eggs;

use GuzzleHttp\Psr7\Utils;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\EggUpstream;
use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\RequestException;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Client\ConnectionException;

class EggUpstreamSource
{
    public function __construct(private EggParserService $parser)
    {
    }

    public function validateUrl(string $url): void
    {
        if (EggCatalogue::isCatalogueUrl($url)) {
            return;
        }

        $parts = parse_url($url);
        if (!filter_var($url, FILTER_VALIDATE_URL) || !in_array($parts['scheme'] ?? '', ['http', 'https'], true)
            || isset($parts['user']) || isset($parts['fragment'])
            || !in_array(strtolower($parts['host'] ?? ''), config('pterodactyl.allowed_egg_hosts'), true)) {
            throw ValidationException::withMessages(['update_url' => 'Use a Pelican catalogue URL or a direct HTTP or HTTPS URL on a host listed in ALLOWED_EGG_HOSTS.']);
        }
    }

    public function download(string $url): string
    {
        $this->validateUrl($url);

        $tooLarge = false;
        try {
            $response = Http::withoutRedirecting()->connectTimeout(3)->timeout(10)->withOptions([
                'decode_content' => false,
                'progress' => static function ($total, $downloaded) use (&$tooLarge): void {
                    // The stream handler ignores callback return values.
                    if (max($total, $downloaded) > EggParserService::MAX_BYTES) {
                        $tooLarge = true;
                        throw new \LengthException();
                    }
                },
            ])->get($url);
        } catch (ConnectionException|RequestException $e) {
            if ($tooLarge) {
                throw new \LengthException();
            }

            throw $e;
        }

        $body = Utils::copyToString($response->toPsrResponse()->getBody(), EggParserService::MAX_BYTES + 1);
        if (strlen($body) > EggParserService::MAX_BYTES) {
            throw new \LengthException();
        }
        if (!$response->ok()) {
            throw ValidationException::withMessages(['update_url' => "The source returned HTTP {$response->status()}. Check the direct URL."]);
        }

        return $body;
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

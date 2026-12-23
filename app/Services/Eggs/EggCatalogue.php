<?php

namespace Pterodactyl\Services\Eggs;

use GuzzleHttp\Psr7\Utils;
use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\HttpClientException;
use Illuminate\Validation\ValidationException;
use Illuminate\Contracts\Cache\Repository as CacheRepository;

class EggCatalogue
{
    private const INDEX = 'https://raw.githubusercontent.com/pelican-eggs/pelican-eggs.github.io/refs/heads/main/content/pelican.json';
    private const CACHE_KEY = 'eggs:catalogue:pelican';
    private const MAX_BYTES = 1048576;

    public function __construct(private CacheRepository $cache)
    {
    }

    public function entries(): array
    {
        return $this->cache->get(self::CACHE_KEY) ?? $this->refresh();
    }

    public function find(string $id): array
    {
        foreach ($this->entries() as $entry) {
            if ($entry['id'] === $id) {
                return $entry;
            }
        }

        throw ValidationException::withMessages(['catalogue' => 'This egg is no longer available. Choose another egg.']);
    }

    public static function isCatalogueUrl(string $url): bool
    {
        return preg_match(
            '~^https://raw\.githubusercontent\.com/pelican-eggs/[a-z0-9-]+/refs/heads/main/(?:[A-Za-z0-9_-](?:[A-Za-z0-9_.-]|%23|%27)*/)*(?:pelican-)?egg-[A-Za-z0-9_.-]+\.(?:json|ya?ml)$~D',
            $url
        ) === 1;
    }

    public function refresh(): array
    {
        try {
            $response = Http::withoutRedirecting()->connectTimeout(3)->timeout(8)->withOptions([
                'decode_content' => false,
                'progress' => static function ($total, $downloaded): void {
                    if (max($total, $downloaded) > self::MAX_BYTES) {
                        throw new \LengthException();
                    }
                },
            ])->get(self::INDEX);

            $body = Utils::copyToString($response->toPsrResponse()->getBody(), self::MAX_BYTES + 1);
            if (!$response->ok() || strlen($body) > self::MAX_BYTES) {
                throw new \UnexpectedValueException();
            }

            $index = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
            if (($index['panel_type'] ?? null) !== 'Pelican' || !is_array($index['nests'] ?? null)) {
                throw new \UnexpectedValueException();
            }

            $entries = $this->parse($index['nests']);
            if (!$entries) {
                throw new \UnexpectedValueException();
            }
        } catch (HttpClientException|\LengthException|\JsonException|\UnexpectedValueException) {
            throw ValidationException::withMessages(['catalogue' => 'The Pelican egg catalogue could not be refreshed. Try again later.']);
        }

        // Replace the last successful catalogue only after validating the new one.
        $this->cache->forever(self::CACHE_KEY, $entries);

        return $entries;
    }

    private function parse(array $nests): array
    {
        $entries = [];
        foreach ($nests as $nest) {
            $category = $nest['nest_type'] ?? null;
            if (!is_string($category) || trim($category) === '' || !is_array($nest['Eggs'] ?? null)) {
                throw new \UnexpectedValueException();
            }

            foreach ($nest['Eggs'] as $item) {
                $egg = $item['egg'] ?? [];
                $version = $egg['meta']['version'] ?? null;
                if (!in_array($version, ['PTDL_v2', 'PLCN_v3'], true)) {
                    continue;
                }

                $name = $egg['name'] ?? null;
                $url = $item['download_url'] ?? null;
                $description = $egg['description'] ?? '';
                if (!is_string($name) || trim($name) === '' || !is_string($url) || !is_string($description)) {
                    throw new \UnexpectedValueException();
                }

                // The index includes literal path characters such as the # in C#.
                $url = str_replace(['#', "'"], ['%23', '%27'], $url);
                if (!self::isCatalogueUrl($url)) {
                    continue;
                }

                $id = hash('sha256', $url);
                $entries[$id] = compact('id', 'name', 'category', 'description', 'version', 'url');
            }
        }

        return array_values($entries);
    }
}

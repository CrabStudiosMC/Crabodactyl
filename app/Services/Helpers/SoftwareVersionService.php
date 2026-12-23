<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Helpers;

use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Contracts\Cache\Repository as CacheRepository;

class SoftwareVersionService
{
    private const VERSION = '/^v?(\d+\.\d+\.\d+(-beta\.[1-9]\d*)?)(?:\+[0-9A-Za-z.-]+)?$/D';

    public function __construct(private CacheRepository $cache)
    {
    }

    /** @return array{status: string, latest: ?string, checked: string} */
    public function panelUpdate(bool $refresh = false): array
    {
        $current = (string) config('app.version');
        $includeBeta = $current === 'canary' || (preg_match(self::VERSION, $current, $version) && isset($version[2]));

        return $this->compare($current, $this->latestRelease('Crabodactyl', $refresh, $includeBeta));
    }

    public function elytraRelease(): array
    {
        return $this->latestRelease('Elytra');
    }

    public function compare(string $current, array $release): array
    {
        $latest = $release['tag'];

        $status = match (true) {
            $release['missing'] => 'unpublished',
            !$latest || !preg_match(self::VERSION, $latest, $remote) => 'unavailable',
            !preg_match(self::VERSION, $current, $installed) => 'development',
            version_compare($installed[1], $remote[1], '<') => 'available',
            default => 'current',
        };

        return [
            'status' => $status,
            'latest' => $status === 'unavailable' ? null : $latest,
            'checked' => $release['checked']->format('d M, H:i T'),
        ];
    }

    public function getDaemon(): ?string
    {
        $tag = $this->elytraRelease()['tag'];

        return $tag ? ltrim($tag, 'v') : null;
    }

    private function newestPanelTag(array $releases): ?string
    {
        $latest = null;
        $newest = null;
        foreach ($releases as $release) {
            $tag = $release['tag_name'] ?? null;
            if (($release['draft'] ?? true) || !is_string($tag) || !preg_match(self::VERSION, $tag, $match)) {
                continue;
            }
            if (($release['prerelease'] ?? false) !== isset($match[2])) {
                continue;
            }
            if ($newest === null || version_compare($match[1], $newest, '>')) {
                $latest = $tag;
                $newest = $match[1];
            }
        }

        return $latest;
    }

    private function latestRelease(string $repository, bool $refresh = false, bool $includeBeta = false): array
    {
        $channel = $includeBeta ? 'beta' : 'stable';
        $key = "crabodactyl:github-release:v3:{$repository}:{$channel}";
        $cached = $this->cache->get($key);
        if ($cached && (!$refresh || $cached['checked']->gt(now()->subMinute()))) {
            return $cached;
        }

        try {
            $url = "https://api.github.com/repos/CrabStudiosMC/{$repository}";
            $endpoint = $includeBeta ? 'releases?per_page=100' : 'releases/latest';
            $response = Http::acceptJson()->timeout(3)->get("{$url}/{$endpoint}");
            $missing = false;
            $tag = null;
            $data = $response->ok() ? $response->json() : null;
            if (is_array($data)) {
                if ($includeBeta && array_is_list($data)) {
                    $tag = $this->newestPanelTag($data);
                    $missing = $data === [];
                } elseif (!$includeBeta) {
                    $candidate = $data['tag_name'] ?? null;
                    if (is_string($candidate) && !str_contains($candidate, '-beta.')) {
                        $tag = $candidate;
                    }
                }
            } elseif (!$includeBeta && $response->notFound()) {
                // GitHub also returns 404 for repositories we cannot access.
                $repo = Http::acceptJson()->timeout(2)->get($url);
                $missing = $repo->ok() && $repo->json('private') === false;
            }
        } catch (ConnectionException) {
            $tag = null;
            $missing = false;
        }

        $release = ['tag' => $tag, 'missing' => $missing, 'checked' => now()];
        $minutes = $release['tag'] || $missing ? config('pterodactyl.cdn.cache_time', 60) : 5;
        $this->cache->put($key, $release, now()->addMinutes($minutes));

        return $release;
    }
}

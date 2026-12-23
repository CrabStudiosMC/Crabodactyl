<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Helpers;

use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Contracts\Cache\Repository as CacheRepository;

class SoftwareVersionService
{
    public function __construct(private CacheRepository $cache)
    {
    }

    /** @return array{status: string, latest: ?string, checked: string} */
    public function panelUpdate(bool $refresh = false): array
    {
        return $this->compare((string) config('app.version'), $this->latestRelease('Crabodactyl', $refresh));
    }

    public function elytraRelease(): array
    {
        return $this->latestRelease('Elytra');
    }

    public function compare(string $current, array $release): array
    {
        $latest = $release['tag'];
        $version = '/^v?(\d+\.\d+\.\d+)(?:\+[0-9A-Za-z.-]+)?$/D';

        $status = match (true) {
            $release['missing'] => 'unpublished',
            !$latest || !preg_match($version, $latest, $remote) => 'unavailable',
            !preg_match($version, $current, $installed) => 'development',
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

    private function latestRelease(string $repository, bool $refresh = false): array
    {
        $key = "crabodactyl:github-release:v2:{$repository}";
        $cached = $this->cache->get($key);
        if ($cached && (!$refresh || $cached['checked']->gt(now()->subMinute()))) {
            return $cached;
        }

        try {
            $url = "https://api.github.com/repos/CrabStudiosMC/{$repository}";
            $response = Http::acceptJson()->timeout(3)->get("{$url}/releases/latest");
            $tag = $response->ok() ? $response->json('tag_name') : null;
            $missing = false;
            if ($response->notFound()) {
                // GitHub also returns 404 for repositories we cannot access.
                $repo = Http::acceptJson()->timeout(2)->get($url);
                $missing = $repo->ok() && $repo->json('private') === false;
            }
        } catch (ConnectionException) {
            $tag = null;
            $missing = false;
        }

        $release = ['tag' => is_string($tag) ? $tag : null, 'missing' => $missing, 'checked' => now()];
        $minutes = $release['tag'] || $missing ? config('pterodactyl.cdn.cache_time', 60) : 5;
        $this->cache->put($key, $release, now()->addMinutes($minutes));

        return $release;
    }
}

<?php

namespace Pterodactyl\Http\Controllers\Admin\Servers;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Http\Controllers\Controller;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\ConnectionException;

class PaperController extends Controller
{
    public function versions(): array
    {
        return Cache::remember('paper.versions', 600, function () {
            $versions = $this->fetch('versions')['versions'] ?? [];
            abort_unless(is_array($versions) && array_is_list($versions) && $versions, 502);

            return array_map(function (array $entry) {
                $version = $entry['version'];
                $id = $version['id'];
                // Paper recommends newer runtimes than the minimum for some older releases.
                $recommended = match (true) {
                    version_compare($id, '26.1', '>=') => 25,
                    version_compare($id, '1.20', '>=') => 21,
                    version_compare($id, '1.17', '>=') => 17,
                    version_compare($id, '1.16.5', '>=') => 16,
                    version_compare($id, '1.12', '>=') => 11,
                    default => 8,
                };

                return ['id' => $id, 'java' => max($recommended, $version['java']['version']['minimum'])];
            }, $versions);
        });
    }

    public function builds(string $version): array
    {
        return Cache::remember("paper.builds.$version", 300, function () use ($version) {
            $builds = $this->fetch("versions/$version/builds");
            abort_unless(array_is_list($builds), 502);

            return array_map(fn (array $build) => [
                'id' => $build['id'],
                'channel' => $build['channel'],
            ], $builds);
        });
    }

    private function fetch(string $endpoint): array
    {
        try {
            $data = Http::withUserAgent('Crabodactyl/1.0 (https://github.com/CrabCraftMC/Pyrodactyl)')
                ->timeout(10)
                ->get("https://fill.papermc.io/v3/projects/paper/$endpoint")
                ->throw()
                ->json();
        } catch (ConnectionException|RequestException) {
            abort(502, 'PaperMC downloads are unavailable.');
        }

        abort_unless(is_array($data), 502);

        return $data;
    }
}

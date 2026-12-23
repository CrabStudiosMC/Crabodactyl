<?php

namespace Pterodactyl\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Redis;
use Illuminate\Http\Client\Pool;
use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\Response as NodeResponse;

class PanelHealthService
{
    public const MAX_AGE = 180;
    private const MAX_SYSTEM_BYTES = 65536;

    public function checks(): array
    {
        $checks = [];
        // Avoid a second round of connection retries in Laravel's query runner.
        $database = rescue(fn () => DB::connection()->getPdo()->query('SELECT 1')->fetchColumn(), report: false);
        $checks['Database'] = ['status' => $database ? 'Healthy' : 'Unavailable'];

        $cache = config('cache.default');
        $cacheStore = config("cache.stores.$cache");
        $queue = config('queue.connections.' . config('queue.default'));
        $driver = $queue['driver'] ?? null;
        try {
            $beats = Cache::many(['health:scheduler', 'health:worker']);
            $writable = Cache::put('health:probe', 1, 30);
        } catch (\Throwable) {
            $writable = false;
        }
        $checks["Cache ($cache)"] = ['status' => $writable ? 'Healthy' : 'Unavailable'];

        // A Redis cache already exercised its connection. Probe only distinct dependencies.
        $cacheConnection = ($cacheStore['driver'] ?? null) === 'redis' ? $cacheStore['connection'] : null;
        $redis = [];
        if ($driver === 'redis') {
            $redis[] = $queue['connection'];
        }
        if (config('session.driver') === 'redis') {
            $redis[] = config('session.connection') ?? 'default';
        }
        foreach (array_diff(array_unique($redis), [$cacheConnection]) as $connection) {
            $pong = rescue(fn () => Redis::connection($connection)->ping(), report: false);
            $checks["Redis ($connection)"] = ['status' => $pong ? 'Healthy' : 'Unavailable'];
        }

        $checks['Scheduler'] = $this->heartbeat($beats['health:scheduler'] ?? null);
        $checks['Queue worker'] = match ($driver) {
            'sync' => ['status' => 'Synchronous'],
            null, 'null' => ['status' => 'Unavailable'],
            default => $this->heartbeat($beats['health:worker'] ?? null),
        };

        return $checks;
    }

    public function healthy(array $checks): bool
    {
        return !array_diff(array_column($checks, 'status'), ['Healthy', 'Synchronous']);
    }

    /**
     * @param  \Pterodactyl\Models\Node[]  $nodes
     * @return array<int, array{reachable: bool, version: ?string}>
     */
    public function nodeSystems(array $nodes): array
    {
        $responses = Http::pool(function (Pool $pool) use ($nodes) {
            foreach ($nodes as $node) {
                $token = rescue(fn () => $node->getDecryptedKey(), report: false);
                if ($token) {
                    $pool->as((string) $node->id)->withToken($token)->acceptJson()
                        ->withoutRedirecting()->connectTimeout(1)->timeout(2)
                        ->withOptions([
                            'decode_content' => false,
                            'progress' => static fn ($total, $read) => max($total, $read) > self::MAX_SYSTEM_BYTES,
                        ])
                        ->get($node->getConnectionAddress() . '/api/system');
                }
            }
        });

        $systems = [];
        foreach ($nodes as $node) {
            $response = $responses[$node->id] ?? null;
            $data = $response instanceof NodeResponse && $response->ok() && strlen($response->body()) <= self::MAX_SYSTEM_BYTES
                ? $response->json() : null;
            $version = $data['version'] ?? null;
            $hasVersion = is_string($version) && trim($version) !== '';

            $systems[$node->id] = [
                'reachable' => $hasVersion || isset($data['os'], $data['architecture']),
                'version' => $hasVersion ? mb_substr(trim($version), 0, 80) : null,
            ];
        }

        return $systems;
    }

    private function heartbeat(mixed $timestamp): array
    {
        $now = now()->timestamp;
        // Redis returns integer values as decimal strings.
        $timestamp = filter_var($timestamp, FILTER_VALIDATE_INT);
        if ($timestamp <= 0 || $timestamp > $now) {
            return ['status' => 'Unavailable'];
        }

        return [
            'status' => $now - $timestamp > self::MAX_AGE ? 'Stale' : 'Healthy',
            'age' => $now - $timestamp,
        ];
    }
}

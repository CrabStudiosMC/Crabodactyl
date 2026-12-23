<?php

namespace Pterodactyl\Services\Setup;

use Illuminate\Http\Request;
use Illuminate\Redis\RedisManager;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\ValidationException;

class PanelServices
{
    private const PATH = 'var/setup/services.enc';

    public static function current(): array
    {
        return [
            'cache' => config('cache.default'),
            'queue' => config('queue.default'),
            'session' => config('session.driver'),
        ];
    }

    public static function restore(): void
    {
        $path = base_path(self::PATH);
        if (config('pterodactyl.load_environment_only') || !is_file($path)) {
            return;
        }

        $services = json_decode(Crypt::decryptString(File::get($path)), true, flags: JSON_THROW_ON_ERROR);
        if (isset($services['redis'])) {
            config(['database.redis' => self::redisConfig($services['redis'])]);
        }
        if ($services['session'] !== config('session.driver')) {
            config(['session.connection' => $services['session'] === 'redis' ? 'sessions' : null]);
        }
        config([
            'cache.default' => $services['cache'],
            'queue.default' => $services['queue'],
            'session.driver' => $services['session'],
        ]);
    }

    public static function validate(Request $request): array
    {
        abort_if(config('pterodactyl.load_environment_only'), 403);
        $rules = [
            'advanced' => 'required|array:cache,queue,session,redis',
            'advanced.cache' => 'required|string|in:file,redis',
            'advanced.queue' => 'required|string|in:database,redis,sync',
            'advanced.session' => 'required|string|in:file,database,cookie,redis',
        ];
        $usesRedis = in_array('redis', [
            $request->input('advanced.cache'),
            $request->input('advanced.queue'),
            $request->input('advanced.session'),
        ], true);
        if ($usesRedis && !in_array('redis', self::current(), true)) {
            $rules += [
                'advanced.redis' => 'required|array:host,port,username,password',
                'advanced.redis.host' => ['required', 'string', 'max:253', 'regex:/\A[a-zA-Z0-9_.:-]+\z/'],
                'advanced.redis.port' => 'required|integer|between:1,65535',
                'advanced.redis.username' => 'nullable|string|max:128',
                'advanced.redis.password' => 'nullable|string|max:1024',
            ];
        } else {
            $rules['advanced.redis'] = 'exclude';
        }
        $services = $request->validate($rules)['advanced'];
        if ($usesRedis) {
            self::testRedis($services);
        }

        return $services;
    }

    private static function redisConfig(array $input): array
    {
        $config = config('database.redis');
        foreach (['default', 'sessions'] as $name) {
            $config[$name] = [
                'scheme' => 'tcp',
                'host' => $input['host'],
                'port' => (int) $input['port'],
                'username' => $input['username'] ?? null,
                'password' => $input['password'] ?? null,
                'database' => $config[$name]['database'],
            ];
        }

        return $config;
    }

    private static function testRedis(array $services): void
    {
        $config = isset($services['redis']) ? self::redisConfig($services['redis']) : config('database.redis');
        $connections = [];
        if ($services['session'] === 'redis') {
            $connections[] = config('session.driver') === 'redis' ? (config('session.connection') ?: 'default') : 'sessions';
        }
        if ($services['cache'] === 'redis') {
            $connections[] = config('cache.stores.redis.connection');
        }
        if ($services['queue'] === 'redis') {
            $connections[] = config('queue.connections.redis.connection');
        }

        try {
            foreach (array_unique($connections) as $name) {
                $config[$name]['timeout'] = $config[$name]['read_write_timeout'] = 3;
                $connection = (new RedisManager(app(), $config['client'], $config))->connection($name);
                $key = 'setup:' . bin2hex(random_bytes(16));
                $connection->setex($key, 15, 'ok');
                $result = $connection->get($key);
                $connection->del($key);
                if ($result !== 'ok') {
                    throw new \RuntimeException();
                }
            }
        } catch (\Throwable) {
            throw ValidationException::withMessages(['advanced.redis' => 'Could not read and write to Redis. Check the connection and permissions.']);
        }
    }

    public static function save(array $services): void
    {
        if (!$services || $services == self::current()) {
            return;
        }

        try {
            File::ensureDirectoryExists(base_path('var/setup'), 0700);
            File::replace(base_path(self::PATH), Crypt::encryptString(json_encode($services, JSON_THROW_ON_ERROR)), 0600);
        } catch (\Throwable) {
            throw ValidationException::withMessages(['advanced' => 'Grant the web server write access to var/setup or keep the existing settings.']);
        }
    }

    public static function transferSession(Request $request, array $services): void
    {
        if (!$services || $services['session'] === config('session.driver')) {
            return;
        }

        // Keep the freshly regenerated ID, CSRF token and signed-in device. StartSession
        // will save this request's store once, using the new handler.
        if (isset($services['redis'])) {
            config(['database.redis' => self::redisConfig($services['redis'])]);
        }
        config(['session.connection' => $services['session'] === 'redis' ? 'sessions' : null]);
        $session = $request->session();
        $session->setHandler(app('session')->driver($services['session'])->getHandler());
        $session->setRequestOnHandler($request);
    }
}

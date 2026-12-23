<?php

namespace Pterodactyl\Services\Setup;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\ValidationException;

class PanelDatabase
{
    public static function pending(): bool
    {
        return config('database.default') === 'setup';
    }

    public static function restore(): void
    {
        $path = base_path('var/setup/database.enc');
        if (self::pending() && is_file($path)) {
            self::connect(json_decode(Crypt::decryptString(File::get($path)), true, flags: JSON_THROW_ON_ERROR));
        }
    }

    public static function summary(): array
    {
        $driver = self::pending() ? 'sqlite' : config('database.default');
        $connection = config("database.connections.$driver");

        return [
            'configured' => !self::pending(),
            'driver' => $driver,
            'host' => $connection['host'] ?? '',
            'port' => (int) ($connection['port'] ?? 0),
            'database' => $driver === 'sqlite' ? '' : $connection['database'],
            'username' => $connection['username'] ?? '',
        ];
    }

    private static function connect(array $input): void
    {
        $driver = $input['driver'];
        $connection = config("database.connections.$driver");
        if ($driver === 'sqlite') {
            $connection['database'] = base_path('var/setup/panel.sqlite');
        } else {
            $connection = array_replace($connection, $input, ['url' => null, 'unix_socket' => '']);
        }

        config([
            "database.connections.$driver" => $connection,
            'database.default' => $driver,
            'queue.failed.database' => $driver,
        ]);
    }

    public static function prepare(array $input, string $digest, bool $test): void
    {
        FirstRun::locked(function () use ($input, $digest, $test) {
            abort_unless(self::pending() && FirstRun::authorised($digest), 403);
            $claim = File::get(base_path('var/setup/claim'));
            $sqlite = $input['driver'] === 'sqlite';
            $path = base_path('var/setup/panel.sqlite');
            if ($sqlite && file_exists($path)) {
                throw ValidationException::withMessages(['database' => 'A local database already exists. Check var/setup before continuing.']);
            }

            self::connect($input);
            $created = false;
            $migrating = false;
            try {
                if ($sqlite) {
                    if (!is_writable(dirname($path))) {
                        throw ValidationException::withMessages(['database' => 'Grant the web server write access to var/setup.']);
                    }
                    if ($test) {
                        config(['database.connections.sqlite.database' => ':memory:']);
                    } else {
                        fclose(fopen($path, 'x'));
                        $created = true;
                        chmod($path, 0600);
                    }
                } else {
                    config(['database.connections.' . $input['driver'] . '.options.' . \PDO::ATTR_TIMEOUT => 5]);
                }

                // Both engines speak the MySQL protocol. Detect again at install time
                // so the saved connection always matches the server we migrate.
                if ($input['driver'] === 'mysql' && DB::connection()->isMaria()) {
                    $input['driver'] = 'mariadb';
                    self::connect($input);
                    config(['database.connections.mariadb.options.' . \PDO::ATTR_TIMEOUT => 5]);
                }

                $schema = DB::connection()->getSchemaBuilder();
                if ($schema->getTables() || $schema->getViews()) {
                    throw ValidationException::withMessages(['database' => 'Choose an empty database. This one already contains tables or views.']);
                }
                if ($test) {
                    return;
                }

                $migrating = true;
                if ($sqlite) {
                    // Avoid a disk flush for every DDL statement on a new, unpublished file.
                    DB::statement('PRAGMA synchronous = NORMAL');
                    DB::statement('PRAGMA journal_mode = WAL');
                }
                // Run the PHP migrations directly. HTTP workers need no access to shell clients.
                $migrator = app('migrator');
                $migrator->getRepository()->createRepository();
                $migrator->run(database_path('migrations'));
                DB::table('settings')->insert(['key' => FirstRun::CLAIM, 'value' => $claim]);
                File::replace(base_path('var/setup/database.enc'), Crypt::encryptString(json_encode($input, JSON_THROW_ON_ERROR)), 0600);
            } catch (ValidationException $e) {
                throw $e;
            } catch (\Throwable $e) {
                if ($created) {
                    DB::purge('sqlite');
                    File::delete($path);
                }
                // Database exceptions can contain credentials or connection details.
                logger()->warning('Panel database setup failed.', ['exception' => $e::class, 'code' => $e->getCode()]);
                throw ValidationException::withMessages(['database' => $migrating
                    ? 'Could not initialise the database. Check permissions and retry with an empty database.'
                    : 'Could not connect. Check the database details and permissions.']);
            }

            File::delete(base_path('var/setup/claim'));
        });
    }
}

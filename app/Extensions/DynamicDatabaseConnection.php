<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Extensions;

use Pterodactyl\Models\DatabaseHost;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Config\Repository as ConfigRepository;
use Pterodactyl\Contracts\Repository\DatabaseHostRepositoryInterface;

class DynamicDatabaseConnection
{
    public const DB_CHARSET = 'utf8';
    public const DB_COLLATION = 'utf8_unicode_ci';

    /**
     * System databases the panel connects to when issuing DDL. We must not be
     * connected to the database we are dropping, so callers pick a "neutral"
     * database on the host.
     */
    private const SYSTEM_DATABASE = [
        DatabaseHost::DRIVER_MYSQL => 'mysql',
        DatabaseHost::DRIVER_PGSQL => 'postgres',
    ];

    public function __construct(
        protected ConfigRepository $config,
        protected Encrypter $encrypter,
        protected DatabaseHostRepositoryInterface $repository,
    ) {
    }

    /**
     * Adds a dynamic database connection entry to the runtime config.
     *
     * @throws \Pterodactyl\Exceptions\Repository\RecordNotFoundException
     */
    public function set(string $connection, DatabaseHost|int $host, ?string $database = null): void
    {
        if (!$host instanceof DatabaseHost) {
            $host = $this->repository->find($host);
        }

        $driver = in_array($host->driver, DatabaseHost::SUPPORTED_DRIVERS, true)
            ? $host->driver
            : DatabaseHost::DRIVER_MYSQL;

        $database ??= self::SYSTEM_DATABASE[$driver];

        $base = [
            'driver' => $driver,
            'host' => $host->host,
            'port' => $host->port,
            'database' => $database,
            'username' => $host->username,
            'password' => $this->encrypter->decrypt($host->password),
        ];

        $config = $driver === DatabaseHost::DRIVER_PGSQL
            ? $base + [
                'charset' => self::DB_CHARSET,
                'schema' => 'public',
                'sslmode' => 'prefer',
            ]
            : $base + [
                'charset' => self::DB_CHARSET,
                'collation' => self::DB_COLLATION,
            ];

        $this->config->set('database.connections.' . $connection, $config);
    }
}

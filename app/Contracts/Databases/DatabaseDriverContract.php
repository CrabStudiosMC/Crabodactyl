<?php

namespace Pterodactyl\Contracts\Databases;

interface DatabaseDriverContract
{
    /**
     * The Laravel database driver name (e.g. 'mysql', 'pgsql') to use when
     * configuring the dynamic connection that backs this driver.
     */
    public function laravelDriverName(): string;

    /**
     * The default TCP port for this engine, used as a UI hint when an admin
     * is adding a host without specifying a port.
     */
    public function defaultPort(): int;

    /**
     * Verify that the bound connection can issue statements. Throws on failure.
     */
    public function testConnection(): void;

    /**
     * Provision a fresh database + login for the server. Implementations are
     * responsible for executing whatever sequence of DDL their engine needs;
     * callers treat this as one atomic operation.
     *
     * @param string   $database         The fully-qualified database name.
     * @param string   $username         The login / role name.
     * @param string   $password         Plaintext password (will be quoted by the implementation).
     * @param string   $remote           Host pattern for per-user host restrictions. MySQL uses this
     *                                   for `'user'@'host'`; Postgres ignores it.
     * @param int|null $maxConnections   Per-user connection cap, or null. MySQL enforces this; Postgres
     *                                   currently ignores it.
     */
    public function provisionDatabase(
        string $database,
        string $username,
        string $password,
        string $remote,
        ?int $maxConnections,
    ): void;

    /**
     * Tear down a previously-provisioned database + login.
     */
    public function dropDatabase(string $database, string $username, string $remote): void;

    /**
     * Atomically rotate the password for an existing login.
     */
    public function rotatePassword(string $username, string $remote, string $newPassword): void;
}

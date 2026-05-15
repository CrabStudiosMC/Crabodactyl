<?php

namespace Pterodactyl\Extensions\Databases;

use Illuminate\Database\Connection;
use Pterodactyl\Contracts\Databases\DatabaseDriverContract;

class PostgresDriver implements DatabaseDriverContract
{
    public function __construct(private Connection $connection) {}

    public function laravelDriverName(): string
    {
        return 'pgsql';
    }

    public function defaultPort(): int
    {
        return 5432;
    }

    public function testConnection(): void
    {
        $this->connection->select('SELECT 1');
    }

    /**
     * Provision a Postgres database owned by its role. Owner-style provisioning
     * gives the role full rights without explicit GRANTs and mirrors the
     * "user owns their tenant DB" semantics MySQL provides via GRANT ALL.
     *
     * `$remote` is accepted to keep the contract symmetrical with MySQL but is
     * ignored: Postgres host-based auth is governed by `pg_hba.conf` at the
     * server level, not by SQL.
     */
    public function provisionDatabase(
        string $database,
        string $username,
        string $password,
        string $remote,
        ?int $maxConnections,
    ): void {
        $db = $this->quoteIdentifier($database);
        $role = $this->quoteIdentifier($username);
        $pw = $this->quoteString($password);

        // Role must exist before the database since the database is created with
        // it as OWNER.
        $this->connection->statement("CREATE ROLE {$role} WITH LOGIN PASSWORD {$pw}");
        $this->connection->statement("CREATE DATABASE {$db} WITH OWNER = {$role}");
    }

    /**
     * DROP DATABASE … WITH (FORCE) terminates any active sessions to the
     * database before dropping; available in Postgres 13+.
     */
    public function dropDatabase(string $database, string $username, string $remote): void
    {
        $db = $this->quoteIdentifier($database);
        $role = $this->quoteIdentifier($username);

        $this->connection->statement("DROP DATABASE IF EXISTS {$db} WITH (FORCE)");
        $this->connection->statement("DROP ROLE IF EXISTS {$role}");
    }

    public function rotatePassword(string $username, string $remote, string $newPassword): void
    {
        $role = $this->quoteIdentifier($username);
        $pw = $this->quoteString($newPassword);

        $this->connection->statement("ALTER ROLE {$role} WITH PASSWORD {$pw}");
    }

    private function quoteIdentifier(string $identifier): string
    {
        return '"' . str_replace('"', '""', $identifier) . '"';
    }

    private function quoteString(string $value): string
    {
        return $this->connection->getPdo()->quote($value);
    }
}

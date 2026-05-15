<?php

namespace Pterodactyl\Extensions\Databases;

use Illuminate\Database\Connection;
use Pterodactyl\Contracts\Databases\DatabaseDriverContract;

class MysqlDriver implements DatabaseDriverContract
{
    public function __construct(private Connection $connection) {}

    public function laravelDriverName(): string
    {
        return 'mysql';
    }

    public function defaultPort(): int
    {
        return 3306;
    }

    public function testConnection(): void
    {
        $this->connection->select('SELECT 1');
    }

    public function provisionDatabase(
        string $database,
        string $username,
        string $password,
        string $remote,
        ?int $maxConnections,
    ): void {
        $db = $this->quoteIdentifier($database);
        $user = $this->quoteIdentifier($username);
        $host = $this->quoteIdentifier($remote);
        $pw = $this->quoteString($password);

        $createUser = "CREATE USER {$user}@{$host} IDENTIFIED BY {$pw}";
        if (!empty($maxConnections)) {
            $createUser .= " WITH MAX_USER_CONNECTIONS {$maxConnections}";
        }

        $this->connection->statement("CREATE DATABASE IF NOT EXISTS {$db}");
        $this->connection->statement($createUser);
        $this->connection->statement(
            "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, REFERENCES, INDEX, LOCK TABLES, "
            . "CREATE ROUTINE, ALTER ROUTINE, EXECUTE, CREATE TEMPORARY TABLES, CREATE VIEW, SHOW VIEW, "
            . "EVENT, TRIGGER ON {$db}.* TO {$user}@{$host}"
        );
        $this->connection->statement('FLUSH PRIVILEGES');
    }

    public function dropDatabase(string $database, string $username, string $remote): void
    {
        $db = $this->quoteIdentifier($database);
        $user = $this->quoteIdentifier($username);
        $host = $this->quoteIdentifier($remote);

        $this->connection->statement("DROP DATABASE IF EXISTS {$db}");
        $this->connection->statement("DROP USER IF EXISTS {$user}@{$host}");
        $this->connection->statement('FLUSH PRIVILEGES');
    }

    public function rotatePassword(string $username, string $remote, string $newPassword): void
    {
        $user = $this->quoteIdentifier($username);
        $host = $this->quoteIdentifier($remote);
        $pw = $this->quoteString($newPassword);

        $this->connection->statement("ALTER USER {$user}@{$host} IDENTIFIED BY {$pw}");
        $this->connection->statement('FLUSH PRIVILEGES');
    }

    private function quoteIdentifier(string $identifier): string
    {
        return '`' . str_replace('`', '``', $identifier) . '`';
    }

    private function quoteString(string $value): string
    {
        return $this->connection->getPdo()->quote($value);
    }
}

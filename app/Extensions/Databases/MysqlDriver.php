<?php

namespace Pterodactyl\Extensions\Databases;

use Illuminate\Database\Connection;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Contracts\Databases\DatabaseDriverContract;

class MysqlDriver implements DatabaseDriverContract
{
    private ?bool $partialRevokes = null;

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
        $grant = $this->grantPattern($database);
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
        $this->grantPrivileges($grant, "{$user}@{$host}");
        $this->connection->statement('FLUSH PRIVILEGES');
    }

    public function validateGrantName(string $database): void
    {
        $this->grantPattern($database);
    }

    /**
     * Replace an existing wildcard grant for a panel-managed account.
     */
    public function repairDatabaseGrant(string $database, string $username, string $remote): bool
    {
        $grant = $this->grantPattern($database);
        if ($grant === $database) {
            return false;
        }

        // Compare the recorded grant text literally. A wildcard search could match another grant.
        $legacyGrant = $this->connection->selectOne(
            'SELECT 1 FROM mysql.db WHERE User = ? AND Host = ? '
            . 'AND Db = IF(@@lower_case_table_names = 0, ?, LOWER(?))',
            [$username, $remote, $database, $database],
            false,
        );

        if ($legacyGrant === null) {
            return false;
        }

        $account = $this->quoteIdentifier($username) . '@' . $this->quoteIdentifier($remote);

        // Grant before revoking so a failure cannot leave the account without its own schema access.
        $this->grantPrivileges($grant, $account);
        $legacy = $this->quoteIdentifier($database);
        $this->connection->statement("REVOKE ALL PRIVILEGES ON {$legacy}.* FROM {$account}");

        return true;
    }

    private function grantPrivileges(string $pattern, string $account): void
    {
        $grant = $this->quoteIdentifier($pattern);
        $this->connection->statement(
            "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, REFERENCES, INDEX, LOCK TABLES, "
            . "CREATE ROUTINE, ALTER ROUTINE, EXECUTE, CREATE TEMPORARY TABLES, CREATE VIEW, SHOW VIEW, "
            . "EVENT, TRIGGER ON {$grant}.* TO {$account}"
        );
    }

    private function grantPattern(string $database): string
    {
        if ($this->partialRevokes === null) {
            $variable = $this->connection->selectOne("SHOW GLOBAL VARIABLES LIKE 'partial_revokes'", [], false);
            $this->partialRevokes = strcasecmp($variable->Value ?? '', 'ON') === 0;
        }

        // MariaDB and MySQL without partial_revokes interpret unescaped schema names as patterns.
        $pattern = $this->partialRevokes ? $database : addcslashes($database, '\\_%');
        if (mb_strlen($pattern, 'UTF-8') > 64) {
            throw new DisplayException('This database name is too long to grant access safely. Use a shorter name or fewer underscores.');
        }

        return $pattern;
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

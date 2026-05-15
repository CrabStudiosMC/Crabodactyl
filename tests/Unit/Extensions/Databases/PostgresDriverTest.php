<?php

namespace Pterodactyl\Tests\Unit\Extensions\Databases;

use Mockery;
use PDO;
use Illuminate\Database\Connection;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Extensions\Databases\PostgresDriver;

class PostgresDriverTest extends TestCase
{
    private Connection $connection;
    /** @var string[] */
    private array $statements;

    protected function setUp(): void
    {
        parent::setUp();

        $this->statements = [];
        $this->connection = Mockery::mock(Connection::class);
        $this->connection->shouldReceive('statement')->andReturnUsing(function ($sql) {
            $this->statements[] = $sql;
            return true;
        });
        $this->connection->shouldReceive('getPdo')->andReturn(new PDO('sqlite::memory:'));
    }

    public function testProvisionCreatesRoleThenDatabase()
    {
        (new PostgresDriver($this->connection))->provisionDatabase(
            's1_demo',
            'u1_abc',
            'pa$$w0rd',
            '%',
            null,
        );

        $this->assertCount(2, $this->statements);
        $this->assertStringStartsWith('CREATE ROLE "u1_abc" WITH LOGIN PASSWORD ', $this->statements[0]);
        $this->assertStringContainsString('pa$$w0rd', $this->statements[0]);
        $this->assertSame('CREATE DATABASE "s1_demo" WITH OWNER = "u1_abc"', $this->statements[1]);
    }

    public function testProvisionIgnoresMaxConnectionsAndRemote()
    {
        (new PostgresDriver($this->connection))->provisionDatabase('s1_demo', 'u1_abc', 'pw', '10.0.0.1', 5);

        $joined = implode("\n", $this->statements);
        $this->assertStringNotContainsString('MAX_USER_CONNECTIONS', $joined);
        $this->assertStringNotContainsString('10.0.0.1', $joined);
    }

    public function testDropUsesForceAndRemovesRole()
    {
        (new PostgresDriver($this->connection))->dropDatabase('s1_demo', 'u1_abc', '%');

        $this->assertSame([
            'DROP DATABASE IF EXISTS "s1_demo" WITH (FORCE)',
            'DROP ROLE IF EXISTS "u1_abc"',
        ], $this->statements);
    }

    public function testRotatePasswordIssuesAlterRole()
    {
        (new PostgresDriver($this->connection))->rotatePassword('u1_abc', '%', 'new-pw');

        $this->assertCount(1, $this->statements);
        $this->assertStringStartsWith('ALTER ROLE "u1_abc" WITH PASSWORD ', $this->statements[0]);
        $this->assertStringContainsString('new-pw', $this->statements[0]);
    }

    public function testIdentifierDoubleQuotesAreEscaped()
    {
        (new PostgresDriver($this->connection))->dropDatabase('s1_"evil', 'u1_"evil', '%');

        $this->assertSame('DROP DATABASE IF EXISTS "s1_""evil" WITH (FORCE)', $this->statements[0]);
        $this->assertSame('DROP ROLE IF EXISTS "u1_""evil"', $this->statements[1]);
    }
}

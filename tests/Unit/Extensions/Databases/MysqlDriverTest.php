<?php

namespace Pterodactyl\Tests\Unit\Extensions\Databases;

use Mockery;
use PDO;
use Illuminate\Database\Connection;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Extensions\Databases\MysqlDriver;

class MysqlDriverTest extends TestCase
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

    public function testProvisionDatabaseIssuesExpectedStatements()
    {
        (new MysqlDriver($this->connection))->provisionDatabase(
            's1_demo',
            'u1_abc',
            'pa$$w0rd',
            '%',
            null,
        );

        $this->assertCount(4, $this->statements);
        $this->assertSame('CREATE DATABASE IF NOT EXISTS `s1_demo`', $this->statements[0]);
        $this->assertStringStartsWith("CREATE USER `u1_abc`@`%` IDENTIFIED BY ", $this->statements[1]);
        $this->assertStringContainsString('pa$$w0rd', $this->statements[1]);
        $this->assertStringNotContainsString('MAX_USER_CONNECTIONS', $this->statements[1]);
        $this->assertStringContainsString('GRANT SELECT, INSERT, UPDATE, DELETE', $this->statements[2]);
        $this->assertStringContainsString('ON `s1_demo`.* TO `u1_abc`@`%`', $this->statements[2]);
        $this->assertSame('FLUSH PRIVILEGES', $this->statements[3]);
    }

    public function testProvisionDatabaseAddsMaxConnections()
    {
        (new MysqlDriver($this->connection))->provisionDatabase('s1_demo', 'u1_abc', 'pw', '10.0.0.1', 5);

        $this->assertStringEndsWith('WITH MAX_USER_CONNECTIONS 5', $this->statements[1]);
    }

    public function testDropDatabaseIssuesExpectedStatements()
    {
        (new MysqlDriver($this->connection))->dropDatabase('s1_demo', 'u1_abc', '%');

        $this->assertSame([
            'DROP DATABASE IF EXISTS `s1_demo`',
            'DROP USER IF EXISTS `u1_abc`@`%`',
            'FLUSH PRIVILEGES',
        ], $this->statements);
    }

    public function testRotatePasswordIssuesExpectedStatements()
    {
        (new MysqlDriver($this->connection))->rotatePassword('u1_abc', '%', 'new-pw');

        $this->assertCount(2, $this->statements);
        $this->assertStringStartsWith('ALTER USER `u1_abc`@`%` IDENTIFIED BY ', $this->statements[0]);
        $this->assertStringContainsString('new-pw', $this->statements[0]);
        $this->assertSame('FLUSH PRIVILEGES', $this->statements[1]);
    }

    public function testIdentifierBackticksAreEscaped()
    {
        // A malicious identifier containing a backtick should be escaped, not interpolated.
        (new MysqlDriver($this->connection))->dropDatabase('s1_`evil', 'u1_`evil', '%');

        $this->assertSame('DROP DATABASE IF EXISTS `s1_``evil`', $this->statements[0]);
        $this->assertSame('DROP USER IF EXISTS `u1_``evil`@`%`', $this->statements[1]);
    }
}

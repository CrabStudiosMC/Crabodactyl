<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Integration\Services\Databases;

use Mockery\MockInterface;
use Illuminate\Database\Connection;
use Pterodactyl\Models\Database;
use Pterodactyl\Models\DatabaseHost;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Extensions\Databases\MysqlDriver;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Contracts\Databases\DatabaseDriverContract;
use Pterodactyl\Extensions\Databases\DatabaseDriverFactory;
use Pterodactyl\Services\Databases\DatabaseManagementService;
use Pterodactyl\Exceptions\Repository\DuplicateDatabaseNameException;
use Pterodactyl\Exceptions\Service\Database\TooManyDatabasesException;
use Pterodactyl\Exceptions\Service\Database\DatabaseClientFeatureNotEnabledException;

class DatabaseManagementServiceTest extends IntegrationTestCase
{
    private MockInterface $driverFactory;
    private MockInterface $driver;

    public function setUp(): void
    {
        parent::setUp();

        config()->set('pterodactyl.client_features.databases.enabled', true);

        $this->driver = $this->mock(DatabaseDriverContract::class);
        $this->driverFactory = $this->mock(DatabaseDriverFactory::class);
    }

    public function testUniqueDatabaseNameIsGeneratedCorrectly()
    {
        $this->assertSame('s1_example', DatabaseManagementService::generateUniqueDatabaseName('example', 1));
        $this->assertSame('s123_something_else', DatabaseManagementService::generateUniqueDatabaseName('something_else', 123));
        $this->assertSame('s123_' . str_repeat('a', 43), DatabaseManagementService::generateUniqueDatabaseName(str_repeat('a', 100), 123));
    }

    public function testExceptionIsThrownIfClientDatabasesAreNotEnabled()
    {
        config()->set('pterodactyl.client_features.databases.enabled', false);

        $this->expectException(DatabaseClientFeatureNotEnabledException::class);

        $server = $this->createServerModel();
        $this->getService()->create($server, []);
    }

    public function testDatabaseCannotBeCreatedIfServerHasReachedLimit()
    {
        $server = $this->createServerModel(['database_limit' => 2]);
        $host = DatabaseHost::factory()->create(['node_id' => $server->node_id]);

        Database::factory()->times(2)->create(['server_id' => $server->id, 'database_host_id' => $host->id]);

        $this->expectException(TooManyDatabasesException::class);

        $this->getService()->create($server, []);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('invalidDataDataProvider')]
    public function testEmptyDatabaseNameOrInvalidNameTriggersAnException(array $data)
    {
        $server = $this->createServerModel();

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('The database name passed to DatabaseManagementService::handle MUST be prefixed with "s{server_id}_".');

        $this->getService()->create($server, $data);
    }

    public function testCreatingDatabaseWithIdenticalNameTriggersAnException()
    {
        $server = $this->createServerModel();
        $name = DatabaseManagementService::generateUniqueDatabaseName('soemthing', $server->id);

        $host = DatabaseHost::factory()->create(['node_id' => $server->node_id]);
        $host2 = DatabaseHost::factory()->create(['node_id' => $server->node_id]);
        Database::factory()->create([
            'database' => $name,
            'database_host_id' => $host->id,
            'server_id' => $server->id,
        ]);

        $this->expectException(DuplicateDatabaseNameException::class);
        $this->expectExceptionMessage('A database with that name already exists for this server.');

        $this->getService()->create($server, [
            'database' => $name,
            'database_host_id' => $host2->id,
        ]);

        $this->assertDatabaseMissing('databases', ['server_id' => $server->id]);
    }

    public function testServerDatabaseCanBeCreated()
    {
        $server = $this->createServerModel();
        $name = DatabaseManagementService::generateUniqueDatabaseName('soemthing', $server->id);

        $host = DatabaseHost::factory()->create(['node_id' => $server->node_id]);

        $username = null;
        $password = null;

        $this->driverFactory->expects('forHost')->with(\Mockery::type(DatabaseHost::class))->andReturn($this->driver);
        $this->driver->expects('provisionDatabase')->with(
            $name,
            \Mockery::on(function ($value) use (&$username) {
                $username = $value;
                return true;
            }),
            \Mockery::on(function ($value) use (&$password) {
                $password = $value;
                return true;
            }),
            '%',
            null,
        );

        $response = $this->getService()->create($server, [
            'remote' => '%',
            'database' => $name,
            'database_host_id' => $host->id,
        ]);

        $this->assertInstanceOf(Database::class, $response);
        $this->assertSame($response->server_id, $server->id);
        $this->assertMatchesRegularExpression('/^(u\d+_)(\w){10}$/', $username);
        $this->assertSame(24, strlen($password));

        $this->assertDatabaseHas('databases', ['server_id' => $server->id, 'id' => $response->id]);
    }

    public function testExceptionEncounteredWhileCreatingDatabaseAttemptsToCleanup()
    {
        $server = $this->createServerModel();
        $name = DatabaseManagementService::generateUniqueDatabaseName('soemthing', $server->id);

        $host = DatabaseHost::factory()->create(['node_id' => $server->node_id]);

        $this->driverFactory->expects('forHost')->twice()->andReturn($this->driver);
        $this->driver->expects('provisionDatabase')->andThrows(new \BadMethodCallException());
        $this->driver->expects('dropDatabase')->andThrows(new \InvalidArgumentException());

        $this->expectException(\BadMethodCallException::class);

        $this->getService()->create($server, [
            'remote' => '%',
            'database' => $name,
            'database_host_id' => $host->id,
        ]);

        $this->assertDatabaseMissing('databases', ['server_id' => $server->id]);
    }

    public function testGrantLengthFailureDoesNotDropAnExistingRemoteDatabase(): void
    {
        $server = $this->createServerModel();
        $host = DatabaseHost::factory()->create(['node_id' => $server->node_id]);
        $name = DatabaseManagementService::generateUniqueDatabaseName(str_repeat('_', 40), $server->id);
        $remote = \Mockery::mock(Connection::class);
        $remote->expects('selectOne')->with("SHOW GLOBAL VARIABLES LIKE 'partial_revokes'", [], false)->andReturnNull();
        $remote->shouldNotReceive('statement');
        $this->driverFactory->expects('forHost')->andReturn(new MysqlDriver($remote));

        try {
            $this->getService()->create($server, [
                'remote' => '%',
                'database' => $name,
                'database_host_id' => $host->id,
            ]);
            $this->fail('Expected a grant length error.');
        } catch (DisplayException $exception) {
            $this->assertStringContainsString('too long', $exception->getMessage());
        }

        $this->assertDatabaseMissing('databases', ['server_id' => $server->id, 'database' => $name]);
    }

    public static function invalidDataDataProvider(): array
    {
        return [
            [[]],
            [['database' => '']],
            [['database' => 'something']],
            [['database' => 's_something']],
            [['database' => 's12s_something']],
            [['database' => 's12something']],
        ];
    }

    private function getService(): DatabaseManagementService
    {
        return $this->app->make(DatabaseManagementService::class);
    }
}

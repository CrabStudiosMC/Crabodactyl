<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Admin\Nodes;

use Mockery;
use Illuminate\Http\Request;
use Pterodactyl\Models\Node;
use Pterodactyl\Tests\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Repositories\Daemon\DaemonConfigurationRepository;
use Pterodactyl\Http\Controllers\Admin\Nodes\SystemInformationController;

class SystemInformationControllerTest extends TestCase
{
    #[DataProvider('cpuCounts')]
    public function testCpuCountIsNormalisedToAnInteger(array $data, int $expected): void
    {
        $node = new Node();
        $repository = Mockery::mock(DaemonConfigurationRepository::class);
        $repository->shouldReceive('setNode')->once()->with($node)->andReturnSelf();
        $repository->shouldReceive('getSystemInformation')->once()->andReturn($data);

        $response = (new SystemInformationController($repository))(new Request(), $node);

        $this->assertSame($expected, $response->getData()->system->cpus);
    }

    public static function cpuCounts(): array
    {
        return [
            'integer' => [['cpu_count' => 8], 8],
            'numeric string' => [['cpu_count' => '8'], 8],
            'missing' => [[], 0],
            'non-numeric text' => [['cpu_count' => '<strong>unknown</strong>'], 0],
        ];
    }
}

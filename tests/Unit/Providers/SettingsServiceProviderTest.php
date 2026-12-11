<?php

namespace Pterodactyl\Tests\Unit\Providers;

use Psr\Log\NullLogger;
use PHPUnit\Framework\TestCase;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;
use Illuminate\Contracts\Encryption\Encrypter;
use Pterodactyl\Providers\SettingsServiceProvider;
use Pterodactyl\Contracts\Repository\SettingsRepositoryInterface;

class SettingsServiceProviderTest extends TestCase
{
    public function testStoredDaemonTimeoutsAreLoadedAsNumbers(): void
    {
        $config = $this->loadTimeouts('60.5', '0');

        $this->assertSame(60.5, $config->get('pterodactyl.guzzle.timeout'));
        $this->assertSame(0.0, $config->get('pterodactyl.guzzle.connect_timeout'));
    }

    public function testInvalidStoredTimeoutsLeaveTheConfiguredValuesInPlace(): void
    {
        $config = $this->loadTimeouts('1e999', 'invalid');

        $this->assertSame(15.0, $config->get('pterodactyl.guzzle.timeout'));
        $this->assertSame(5.0, $config->get('pterodactyl.guzzle.connect_timeout'));
    }

    private function loadTimeouts(string $timeout, string $connectTimeout): Repository
    {
        $config = new Repository(['pterodactyl' => ['guzzle' => [
            'timeout' => 15.0,
            'connect_timeout' => 5.0,
        ]]]);
        $settings = $this->createStub(SettingsRepositoryInterface::class);
        $settings->method('all')->willReturn(collect([
            (object) ['key' => 'settings::pterodactyl:guzzle:timeout', 'value' => $timeout],
            (object) ['key' => 'settings::pterodactyl:guzzle:connect_timeout', 'value' => $connectTimeout],
        ]));

        $provider = new class (new Container()) extends SettingsServiceProvider {
            protected array $keys = ['pterodactyl:guzzle:timeout', 'pterodactyl:guzzle:connect_timeout'];
        };
        $provider->boot($config, $this->createStub(Encrypter::class), new NullLogger(), $settings);

        return $config;
    }
}

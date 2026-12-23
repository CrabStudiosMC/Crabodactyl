<?php

namespace Pterodactyl\Tests\Unit\Configuration;

use Pterodactyl\Tests\TestCase;
use Symfony\Component\Yaml\Yaml;

class LocalComposePersistenceTest extends TestCase
{
    public function testContainerRecreationPreservesPanelAndElytraIdentity(): void
    {
        $compose = Yaml::parseFile(base_path('docker-compose.local.yml'));
        $panel = $compose['services']['panel'];
        $elytra = $compose['services']['elytra'];

        // APP_KEY (and therefore the deterministic Rustic repository password) lives here.
        $this->assertContains('./srv/var:/app/var', $panel['volumes']);
        $this->assertArrayNotHasKey('APP_KEY', $panel['environment']);

        // The database retains the encrypted node token while both containers share the same
        // generated daemon configuration file containing that token.
        $this->assertContains('database-data:/var/lib/mysql', $compose['services']['database']['volumes']);
        $this->assertArrayHasKey('database-data', $compose['volumes']);
        $this->assertContains('${ELYTRA_CONFIG_DIR:-./srv/elytra/config}:/etc/elytra', $panel['volumes']);
        $this->assertContains('${ELYTRA_CONFIG_DIR:-./srv/elytra/config}/config.yml:/etc/elytra/config.yml', $elytra['volumes']);

        // Keep existing local repositories and daemon state across image rebuilds/recreation.
        $this->assertContains('/var/lib/elytra:/var/lib/elytra', $elytra['volumes']);

        $entrypoint = file_get_contents(base_path('.github/docker/entrypoint.sh'));
        $this->assertIsString($entrypoint);
        $this->assertStringContainsString('ln -s /app/var/.env /app/', $entrypoint);
        $this->assertStringContainsString('source /app/.env', $entrypoint);
        $this->assertStringContainsString('APP_ENVIRONMENT_ONLY=true php artisan key:generate', $entrypoint);
    }
}

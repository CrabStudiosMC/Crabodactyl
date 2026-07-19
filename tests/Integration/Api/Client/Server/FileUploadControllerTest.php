<?php

namespace Pterodactyl\Tests\Integration\Api\Client\Server;

use Pterodactyl\Tests\Integration\Api\Client\ClientApiIntegrationTestCase;

class FileUploadControllerTest extends ClientApiIntegrationTestCase
{
    public function testUploadUrlUsesBrowserFacingNodeAddress(): void
    {
        [$user, $server] = $this->generateTestAccount();

        $server->node->forceFill([
            'fqdn' => 'public.example.test',
            'internal_fqdn' => 'elytra.internal',
            'use_separate_fqdns' => true,
            'scheme' => 'http',
            'daemonListen' => 8080,
            'upload_size' => 256,
        ])->save();

        $response = $this->actingAs($user)->getJson("/api/client/servers/elytra/{$server->uuid}/files/upload");

        $response->assertOk();
        $this->assertStringStartsWith(
            'http://public.example.test:8080/upload/file?token=',
            $response->json('attributes.url')
        );
        $this->assertStringNotContainsString('elytra.internal', $response->json('attributes.url'));
        $response->assertJsonPath('attributes.max_file_size', 256 * 1024 * 1024);
    }
}

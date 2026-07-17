<?php

namespace Pterodactyl\Tests\Unit\Services\Captcha\Providers;

use Psr\Log\AbstractLogger;
use Pterodactyl\Tests\TestCase;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Http;
use Pterodactyl\Services\Captcha\Providers\HCaptchaProvider;

class HCaptchaProviderTest extends TestCase
{
    public function testTransportFailureDoesNotLogSecretsOrTheExceptionMessage(): void
    {
        $logger = new HCaptchaCapturingLogger();
        Log::swap($logger);
        Http::fake(fn () => throw new \RuntimeException('transport-exception-message-secret'));

        $provider = new HCaptchaProvider([
            'site_key' => 'public-site-key',
            'secret_key' => 'hcaptcha-secret-key',
        ]);

        $this->assertFalse($provider->verify('captcha-response-token-secret', '203.0.113.10'));

        $records = json_encode($logger->records, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('transport-exception-message-secret', $records);
        $this->assertStringNotContainsString('captcha-response-token-secret', $records);
        $this->assertStringNotContainsString('hcaptcha-secret-key', $records);
    }
}

final class HCaptchaCapturingLogger extends AbstractLogger
{
    public array $records = [];

    public function log($level, string|\Stringable $message, array $context = []): void
    {
        $this->records[] = compact('level', 'message', 'context');
    }
}

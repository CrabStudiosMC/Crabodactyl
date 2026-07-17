<?php

namespace Pterodactyl\Tests\Unit\Services\Captcha\Providers;

use Psr\Log\AbstractLogger;
use Pterodactyl\Tests\TestCase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Http;
use Pterodactyl\Services\Captcha\Providers\TurnstileProvider;

class TurnstileProviderTest extends TestCase
{
    public function testSuccessfulVerificationDoesNotLogTheTokenOrProviderBody(): void
    {
        $logger = $this->captureLogs();
        Http::fake([
            '*' => Http::response([
                'success' => true,
                'hostname' => 'provider-response-body-secret',
            ]),
        ]);

        $provider = new TurnstileProvider([
            'site_key' => 'public-site-key',
            'secret_key' => 'turnstile-secret-key',
        ]);

        $this->assertTrue($provider->verify('captcha-response-token-secret', '203.0.113.10'));
        Http::assertSent(fn (Request $request) => $request['secret'] === 'turnstile-secret-key'
            && $request['response'] === 'captcha-response-token-secret'
            && $request['remoteip'] === '203.0.113.10');
        $this->assertLogsExclude($logger, [
            'captcha-response-token-secret',
            'provider-response-body-secret',
            'turnstile-secret-key',
        ]);
    }

    public function testProviderFailureReturnsFalseWithoutLoggingTheResponseBody(): void
    {
        $logger = $this->captureLogs();
        Http::fake([
            '*' => Http::response([
                'success' => false,
                'error-codes' => ['invalid-input-response'],
                'detail' => 'provider-response-body-secret',
            ]),
        ]);

        $provider = new TurnstileProvider([
            'site_key' => 'public-site-key',
            'secret_key' => 'turnstile-secret-key',
        ]);

        $this->assertFalse($provider->verify('rejected-captcha-token-secret', '203.0.113.10'));
        $this->assertLogsExclude($logger, [
            'rejected-captcha-token-secret',
            'provider-response-body-secret',
            'turnstile-secret-key',
        ]);
    }

    private function captureLogs(): CapturingLogger
    {
        $logger = new CapturingLogger();
        Log::swap($logger);

        return $logger;
    }

    private function assertLogsExclude(CapturingLogger $logger, array $secrets): void
    {
        $records = json_encode($logger->records, JSON_THROW_ON_ERROR);

        foreach ($secrets as $secret) {
            $this->assertStringNotContainsString($secret, $records);
        }
    }
}

final class CapturingLogger extends AbstractLogger
{
    public array $records = [];

    public function log($level, string|\Stringable $message, array $context = []): void
    {
        $this->records[] = compact('level', 'message', 'context');
    }
}

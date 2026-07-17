<?php

namespace Pterodactyl\Tests\Unit\Http\Middleware;

use Mockery as m;
use Psr\Log\AbstractLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Http\Middleware\VerifyCaptcha;
use Pterodactyl\Services\Captcha\CaptchaManager;
use Pterodactyl\Contracts\Captcha\CaptchaProviderInterface;

class VerifyCaptchaTest extends MiddlewareTestCase
{
    public function testSuccessfulVerificationContinuesWithoutLoggingAuthenticationSecrets(): void
    {
        $logger = $this->captureLogs();
        $manager = m::mock(CaptchaManager::class);
        $provider = m::mock(CaptchaProviderInterface::class);
        $request = $this->makeRequest([
            'user' => 'user@example.com',
            'password' => 'login-password-secret',
            'cf-turnstile-response' => 'captcha-response-secret',
        ]);

        $manager->expects('getDefaultDriver')->andReturn('turnstile');
        $manager->expects('driver')->andReturn($provider);
        $manager->expects('verify')->with('captcha-response-secret', '203.0.113.10')->andReturnTrue();
        $provider->expects('getResponseFieldName')->andReturn('cf-turnstile-response');
        $provider->allows('getName')->andReturn('turnstile');

        $response = (new VerifyCaptcha($manager))->handle($request, fn (Request $nextRequest) => $nextRequest);

        $this->assertSame($request, $response);
        $this->assertLogsExclude($logger, [
            'login-password-secret',
            'captcha-response-secret',
        ]);
    }

    public function testMissingVerificationResponseFailsWithoutLoggingRequestPayload(): void
    {
        $logger = $this->captureLogs();
        $manager = m::mock(CaptchaManager::class);
        $provider = m::mock(CaptchaProviderInterface::class);
        $request = $this->makeRequest([
            'token' => 'password-reset-token-secret',
            'password' => 'new-password-secret',
            'password_confirmation' => 'new-password-secret',
        ]);

        $manager->expects('getDefaultDriver')->andReturn('turnstile');
        $manager->expects('driver')->andReturn($provider);
        $manager->shouldNotReceive('verify');
        $provider->expects('getResponseFieldName')->andReturn('cf-turnstile-response');
        $provider->allows('getName')->andReturn('turnstile');

        try {
            (new VerifyCaptcha($manager))->handle($request, fn (Request $nextRequest) => $nextRequest);
            $this->fail('Expected captcha verification to reject a missing response.');
        } catch (DisplayException $exception) {
            $this->assertSame('Please complete the captcha verification.', $exception->getMessage());
        }

        $this->assertLogsExclude($logger, [
            'password-reset-token-secret',
            'new-password-secret',
        ]);
    }

    public function testFailedVerificationStillReturnsTheExistingDisplayErrorWithoutLoggingTheToken(): void
    {
        $logger = $this->captureLogs();
        $manager = m::mock(CaptchaManager::class);
        $provider = m::mock(CaptchaProviderInterface::class);
        $request = $this->makeRequest([
            'password' => 'login-password-secret',
            'cf-turnstile-response' => 'rejected-captcha-response-secret',
        ]);

        $manager->expects('getDefaultDriver')->andReturn('turnstile');
        $manager->expects('driver')->andReturn($provider);
        $manager->expects('verify')->with('rejected-captcha-response-secret', '203.0.113.10')->andReturnFalse();
        $provider->expects('getResponseFieldName')->andReturn('cf-turnstile-response');
        $provider->allows('getName')->andReturn('turnstile');

        try {
            (new VerifyCaptcha($manager))->handle($request, fn (Request $nextRequest) => $nextRequest);
            $this->fail('Expected captcha verification to reject an invalid response.');
        } catch (DisplayException $exception) {
            $this->assertSame('Captcha verification failed. Please try again.', $exception->getMessage());
        }

        $this->assertLogsExclude($logger, [
            'login-password-secret',
            'rejected-captcha-response-secret',
        ]);
    }

    private function makeRequest(array $data): Request
    {
        return Request::create('/auth/login', 'POST', $data, [], [], [
            'REMOTE_ADDR' => '203.0.113.10',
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

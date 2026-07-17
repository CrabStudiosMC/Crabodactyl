<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Tests\Unit\Http\Middleware;

use Mockery as m;
use Mockery\MockInterface;
use Illuminate\Auth\AuthManager;
use Illuminate\Http\RedirectResponse;
use Pterodactyl\Models\User;
use Pterodactyl\Http\Middleware\RedirectIfAuthenticated;

class RedirectIfAuthenticatedTest extends MiddlewareTestCase
{
    private MockInterface $authManager;

    /**
     * Setup tests.
     */
    public function setUp(): void
    {
        parent::setUp();

        $this->authManager = m::mock(AuthManager::class);
    }

    /**
     * Test that an authenticated user is redirected.
     */
    public function testAuthenticatedUserIsRedirected()
    {
        $this->authManager->shouldReceive('guard')->with(null)->once()->andReturnSelf();
        $this->authManager->shouldReceive('check')->withNoArgs()->once()->andReturn(true);
        $this->request->shouldReceive('expectsJson')->withNoArgs()->once()->andReturn(false);

        $response = $this->getMiddleware()->handle($this->request, $this->getClosureAssertions());
        $this->assertInstanceOf(RedirectResponse::class, $response);
        $this->assertEquals(route('index'), $response->getTargetUrl());
    }

    /**
     * Test the named login route returns the completed response for an authenticated session.
     */
    public function testAuthenticatedJsonLoginRouteReturnsCompletedResponse()
    {
        $user = User::factory()->make();
        $user->id = 1;

        $this->actingAs($user)
            ->postJson('/auth/login')
            ->assertOk()
            ->assertExactJson([
                'data' => [
                    'complete' => true,
                    'intended' => '/',
                ],
            ]);
    }

    /**
     * Test that other authenticated JSON auth requests retain the redirect behavior.
     */
    public function testOtherAuthenticatedJsonRequestIsRedirected()
    {
        $this->authManager->shouldReceive('guard')->with(null)->once()->andReturnSelf();
        $this->authManager->shouldReceive('check')->withNoArgs()->once()->andReturn(true);
        $this->request->shouldReceive('expectsJson')->withNoArgs()->once()->andReturn(true);
        $this->request->shouldReceive('routeIs')->with('auth.post.login')->once()->andReturn(false);

        $response = $this->getMiddleware()->handle($this->request, $this->getClosureAssertions());

        $this->assertInstanceOf(RedirectResponse::class, $response);
        $this->assertEquals(route('index'), $response->getTargetUrl());
    }

    /**
     * Test that a non-authenticated user continues through the middleware.
     */
    public function testNonAuthenticatedUserIsNotRedirected()
    {
        $this->authManager->shouldReceive('guard')->with(null)->once()->andReturnSelf();
        $this->authManager->shouldReceive('check')->withNoArgs()->once()->andReturn(false);

        $this->getMiddleware()->handle($this->request, $this->getClosureAssertions());
    }

    /**
     * Return an instance of the middleware using mocked dependencies.
     */
    private function getMiddleware(): RedirectIfAuthenticated
    {
        return new RedirectIfAuthenticated($this->authManager);
    }
}

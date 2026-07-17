<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Middleware;

use Illuminate\Http\Request;
use Illuminate\Auth\AuthManager;

class RedirectIfAuthenticated
{
    /**
     * RedirectIfAuthenticated constructor.
     */
    public function __construct(private AuthManager $authManager)
    {
    }

    /**
     * Handle an incoming request.
     */
    public function handle(Request $request, \Closure $next, ?string $guard = null): mixed
    {
        if ($this->authManager->guard($guard)->check()) {
            // A restored login page can submit while the browser still has a valid session.
            // Return the login endpoint's JSON contract instead of redirecting the XHR to HTML.
            if ($request->expectsJson() && $request->routeIs('auth.post.login')) {
                return response()->json([
                    'data' => [
                        'complete' => true,
                        'intended' => '/',
                    ],
                ]);
            }

            return redirect()->route('index');
        }

        return $next($request);
    }
}

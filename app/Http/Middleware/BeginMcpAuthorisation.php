<?php

namespace Pterodactyl\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class BeginMcpAuthorisation
{
    public function handle(Request $request, Closure $next): Response
    {
        // A cross-site navigation omits SameSite=Strict cookies. Start a first-party
        // navigation before Laravel opens a replacement session and loses the login.
        if ($request->isMethod('GET') && $request->header('Sec-Fetch-Site') === 'cross-site') {
            return response('<!doctype html><title>Connecting to Crabodactyl</title>'
                . '<script>location.replace("/oauth/authorize" + location.search)</script>', 200, [
                    'Cache-Control' => 'no-store',
                    'Referrer-Policy' => 'no-referrer',
                    'Content-Security-Policy' => "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'",
                ]);
        }

        return $next($request);
    }
}

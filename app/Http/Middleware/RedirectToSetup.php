<?php

namespace Pterodactyl\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Pterodactyl\Services\Setup\FirstRun;

class RedirectToSetup
{
    public function handle(Request $request, Closure $next)
    {
        if (!$request->user() && FirstRun::pending()) {
            return redirect('/setup');
        }

        return $next($request);
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Middleware;

use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;

class VerifyCsrfToken extends PreventRequestForgery
{
    /**
     * The URIs that should be excluded from CSRF verification. These are
     * never hit by the front-end, and require specific token validation
     * to work.
     */
    protected $except = ['remote/*', 'daemon/*'];
}

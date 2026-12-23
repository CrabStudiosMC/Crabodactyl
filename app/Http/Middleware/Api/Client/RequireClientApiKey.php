<?php

namespace Pterodactyl\Http\Middleware\Api\Client;

use Illuminate\Http\Request;
use Pterodactyl\Models\ApiKey;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class RequireClientApiKey
{
    /**
     * Blocks a request to the Client API endpoints if the user is providing an API token
     * that was created for the application API.
     */
    public function handle(Request $request, \Closure $next): mixed
    {
        $token = $request->user()->currentAccessToken();

        if ($token instanceof ApiKey && $token->key_type === ApiKey::TYPE_APPLICATION) {
            throw new AccessDeniedHttpException('You are attempting to use an application API key on an endpoint that requires a client API key.');
        }

        if ($token instanceof ApiKey && str_starts_with($token->identifier, 'mcp_')
            && $request->is('api/client/account/*') && (!$request->isMethod('GET') || $request->is('api/client/account/two-factor'))) {
            throw new AccessDeniedHttpException('OAuth connections cannot change account security or create credentials.');
        }

        return $next($request);
    }
}

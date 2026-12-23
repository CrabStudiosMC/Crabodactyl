<?php

namespace Pterodactyl\Http\Controllers;

use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Pterodactyl\Services\McpOAuth;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\RedirectResponse;

class McpOAuthController extends Controller
{
    public function resource(): JsonResponse
    {
        return response()->json([
            'resource' => McpOAuth::resource(),
            'authorization_servers' => [McpOAuth::issuer()],
            'scopes_supported' => ['mcp'],
            'bearer_methods_supported' => ['header'],
        ]);
    }

    public function metadata(): JsonResponse
    {
        $issuer = McpOAuth::issuer();

        return response()->json([
            'issuer' => $issuer,
            'authorization_endpoint' => $issuer . '/oauth/authorize',
            'registration_endpoint' => $issuer . '/oauth/register',
            'token_endpoint' => $issuer . '/oauth/token',
            'revocation_endpoint' => $issuer . '/oauth/revoke',
            'authorization_response_iss_parameter_supported' => true,
            'token_endpoint_auth_methods_supported' => McpOAuth::METHODS,
            'revocation_endpoint_auth_methods_supported' => McpOAuth::METHODS,
            'response_types_supported' => ['code'],
            'grant_types_supported' => ['authorization_code', 'refresh_token'],
            'code_challenge_methods_supported' => ['S256'],
            'scopes_supported' => ['mcp'],
        ]);
    }

    public function challenge(Request $request): JsonResponse
    {
        abort_unless($request->server->get('MCP_INTERNAL') === '1', 404);

        return response()->json(['error' => 'unauthorized'], 401, [
            'WWW-Authenticate' => 'Bearer resource_metadata="' . McpOAuth::issuer() . '/.well-known/oauth-protected-resource/mcp", scope="mcp"',
        ]);
    }

    public function register(Request $request): JsonResponse
    {
        $uris = $request->json('redirect_uris');
        $method = $request->json('token_endpoint_auth_method', 'client_secret_basic');
        if (!is_array($uris) || !array_is_list($uris) || !$uris || count($uris) > 10) {
            return McpOAuth::error('invalid_redirect_uri');
        }
        foreach ($uris as $uri) {
            if (!is_string($uri) || strlen($uri) > 2048 || !filter_var($uri, FILTER_VALIDATE_URL)
                || !preg_match('~\A(?:https://[a-zA-Z0-9.-]+|http://(?:127\.0\.0\.1|\[::1\]|localhost))(?::\d+)?(?:/[^\s#\\\\]*)?\z~D', $uri)
                || preg_match('/(?:\?|&)(?:code|state|iss|error)=/i', $uri)) {
                return McpOAuth::error('invalid_redirect_uri');
            }
        }
        if (!in_array($method, McpOAuth::METHODS, true)) {
            return McpOAuth::error('invalid_client_metadata');
        }

        $id = Str::random(40);
        $secret = $method === 'none' ? null : Str::random(64);
        DB::table('mcp_oauth_clients')->insert([
            'id' => $id,
            'redirect_uris' => json_encode($uris, JSON_THROW_ON_ERROR),
            'auth_method' => $method,
            'secret_hash' => $secret ? hash('sha256', $secret) : null,
            'created_at' => now(),
        ]);

        return response()->json([
            'client_id' => $id,
            'redirect_uris' => $uris,
            'token_endpoint_auth_method' => $method,
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            'scope' => 'mcp',
        ] + ($secret ? ['client_secret' => $secret, 'client_secret_expires_at' => 0] : []), 201, McpOAuth::NO_STORE);
    }

    public function consent(Request $request)
    {
        $input = $request->query();
        $id = $input['client_id'] ?? null;
        $client = is_string($id) ? DB::table('mcp_oauth_clients')->find($id) : null;
        $uri = $input['redirect_uri'] ?? null;
        abort_unless($client && $client->id === $id && in_array($uri, json_decode($client->redirect_uris, true), true), 400);

        $state = $input['state'] ?? null;
        abort_if(!is_null($state) && (!is_string($state) || strlen($state) > 2048), 400);
        $params = ['redirect_uri' => $uri, 'state' => $state];
        $challenge = $input['code_challenge'] ?? null;
        if (($input['response_type'] ?? null) !== 'code' || ($input['code_challenge_method'] ?? null) !== 'S256'
            || !is_string($challenge) || !preg_match('/^[a-zA-Z0-9_-]{43}$/D', $challenge)) {
            return $this->callback($params, ['error' => 'invalid_request']);
        }
        if (($input['resource'] ?? null) !== McpOAuth::resource()) {
            return $this->callback($params, ['error' => 'invalid_target']);
        }
        if (($input['scope'] ?? 'mcp') !== 'mcp') {
            return $this->callback($params, ['error' => 'invalid_scope']);
        }

        if (!$request->user()) {
            $request->session()->put('mcp.return', '/oauth/authorize?' . http_build_query($input));

            return redirect('/auth/login');
        }

        // A form approves only the request displayed to this user, even across tabs.
        $nonce = Str::random(40);
        $request->session()->put('mcp.consent', $params + [
            'client_id' => $id,
            'user_id' => $request->user()->id,
            'challenge' => $challenge,
            'expires' => now()->addMinutes(10)->timestamp,
            'nonce' => $nonce,
        ]);

        return response()->view('mcp-consent', [
            'nonce' => $nonce,
            'host' => parse_url($uri, PHP_URL_HOST),
            'email' => $request->user()->email,
            'uri' => $uri,
        ], 200, McpOAuth::NO_STORE + [
            'Content-Security-Policy' => "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'",
            'Referrer-Policy' => 'no-referrer',
            'X-Frame-Options' => 'DENY',
        ]);
    }

    public function decide(Request $request): RedirectResponse
    {
        $pending = $request->session()->pull('mcp.consent');
        abort_unless($pending && $pending['user_id'] === $request->user()->id
            && $pending['expires'] > time() && $pending['nonce'] === $request->post('nonce'), 400);

        if ($request->post('decision') !== 'allow') {
            return $this->callback($pending, ['error' => 'access_denied']);
        }

        $code = Str::random(64);
        DB::table('mcp_oauth_grants')->insert([
            'user_id' => $pending['user_id'],
            'client_id' => $pending['client_id'],
            'redirect_uri' => $pending['redirect_uri'],
            'resource' => McpOAuth::resource(),
            'code_hash' => hash('sha256', $code),
            'challenge' => $pending['challenge'],
            'expires_at' => now()->addMinutes(5),
        ]);

        return $this->callback($pending, ['code' => $code]);
    }

    private function callback(array $params, array $result): RedirectResponse
    {
        $uri = $params['redirect_uri'];
        $query = $result + ['state' => $params['state'], 'iss' => McpOAuth::issuer()];

        return redirect()->away($uri . (str_contains($uri, '?') ? '&' : '?') . http_build_query($query, '', '&', PHP_QUERY_RFC3986),
            303, McpOAuth::NO_STORE + ['Referrer-Policy' => 'no-referrer']);
    }

    public function token(Request $request, McpOAuth $oauth): JsonResponse
    {
        return $oauth->exchange($request);
    }

    public function revoke(Request $request, McpOAuth $oauth): JsonResponse
    {
        return $oauth->revoke($request);
    }
}

<?php

namespace Pterodactyl\Tests\Integration\Api\Client;

use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\User;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Services\McpOAuth;

class McpOAuthTest extends ClientApiIntegrationTestCase
{
    public function testGrantIsBoundToTheCallbackVerifierAndMcpListenerAndRotatesOnRefresh(): void
    {
        $redirect = 'https://' . Str::lower(Str::random(12)) . '.invalid/callback';
        $client = $this->postJson('/oauth/register', [
            'redirect_uris' => [$redirect],
            'token_endpoint_auth_method' => 'none',
        ])->assertCreated()->json('client_id');

        $verifier = Str::random(64);
        $params = ['client_id' => $client, 'resource' => McpOAuth::resource()];
        $request = $params + [
            'response_type' => 'code',
            'redirect_uri' => $redirect,
            'state' => Str::random(),
            'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ];
        $this->actingAs(User::factory()->create());
        $this->get('/oauth/authorize?' . http_build_query(['redirect_uri' => $redirect . '/other'] + $request))->assertBadRequest();
        $this->get('/oauth/authorize?' . http_build_query($request))->assertOk();
        $response = $this->post('/oauth/authorize', [
            'nonce' => session('mcp.consent.nonce'),
            'decision' => 'allow',
        ])->assertStatus(303);
        parse_str(parse_url($response->headers->get('Location'), PHP_URL_QUERY), $result);
        $this->assertSame($request['state'], $result['state']);
        $this->assertSame(McpOAuth::issuer(), $result['iss']);

        $exchange = $params + [
            'grant_type' => 'authorization_code',
            'redirect_uri' => $redirect,
            'code_verifier' => $verifier,
            'code' => $result['code'],
        ];
        $this->post('/oauth/token', ['code_verifier' => Str::random(64)] + $exchange)->assertBadRequest();
        $this->post('/oauth/token', ['resource' => $redirect] + $exchange)->assertBadRequest();
        $tokens = $this->post('/oauth/token', $exchange)->assertOk()->json();
        $this->post('/oauth/token', $exchange)->assertBadRequest();
        $this->assertNull(ApiKey::findToken($tokens['access_token']));
        request()->server->set('MCP_INTERNAL', '1');
        $this->assertNotNull(ApiKey::findToken($tokens['access_token']));

        $refresh = $params + ['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refresh_token']];
        $new = $this->post('/oauth/token', $refresh)->assertOk()->json();
        request()->server->set('MCP_INTERNAL', '1');
        $this->assertNull(ApiKey::findToken($tokens['access_token']));
        $this->assertNotNull(ApiKey::findToken($new['access_token']));
        $this->post('/oauth/token', $refresh)->assertBadRequest();
        request()->server->set('MCP_INTERNAL', '1');
        $this->assertNull(ApiKey::findToken($new['access_token']));
        $this->post('/oauth/token', ['refresh_token' => $new['refresh_token']] + $refresh)->assertBadRequest();
        DB::table('mcp_oauth_clients')->where('id', $client)->delete();
    }
}

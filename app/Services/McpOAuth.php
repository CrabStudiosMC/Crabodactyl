<?php

namespace Pterodactyl\Services;

use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Pterodactyl\Models\User;
use Pterodactyl\Models\ApiKey;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Contracts\Encryption\DecryptException;

final class McpOAuth
{
    public const METHODS = ['none', 'client_secret_basic', 'client_secret_post'];
    public const NO_STORE = ['Cache-Control' => 'no-store', 'Pragma' => 'no-cache'];
    private const LIFETIME = 3600;

    public static function issuer(): string
    {
        return rtrim(config('app.url'), '/');
    }

    public static function resource(): string
    {
        return self::issuer() . '/mcp';
    }

    public static function error(string $error): JsonResponse
    {
        return response()->json(['error' => $error], 400, self::NO_STORE);
    }

    private function client(Request $request): ?string
    {
        $basic = $request->getUser();
        $id = $basic ?? $request->post('client_id');
        $secret = $basic !== null ? $request->getPassword() : $request->post('client_secret');
        if (!is_string($id) || ($basic !== null && ($request->post('client_id', $id) !== $id || $request->post('client_secret') !== null))) {
            return null;
        }
        $client = DB::table('mcp_oauth_clients')->find($id);
        if (!$client || $client->id !== $id) {
            return null;
        }
        if ($client->auth_method === 'none') {
            return $basic === null && $secret === null ? $id : null;
        }

        $method = $basic === null ? 'client_secret_post' : 'client_secret_basic';

        return $client->auth_method === $method && is_string($secret)
            && hash_equals($client->secret_hash, hash('sha256', $secret)) ? $id : null;
    }

    public function exchange(Request $request): JsonResponse
    {
        $client = $this->client($request);
        if (!$client) {
            return self::error('invalid_client');
        }
        if ($request->post('resource') !== self::resource()) {
            return self::error('invalid_target');
        }
        if ($request->post('scope', 'mcp') !== 'mcp') {
            return self::error('invalid_scope');
        }

        return DB::transaction(function () use ($request, $client) {
            $grants = DB::table('mcp_oauth_grants')->where('client_id', $client)
                ->where('expires_at', '>', now())->lockForUpdate();
            switch ($request->post('grant_type')) {
                case 'authorization_code':
                    $code = $request->post('code');
                    $verifier = $request->post('code_verifier');
                    if (!is_string($code) || !is_string($verifier) || !preg_match('/^[a-zA-Z0-9._~-]{43,128}$/D', $verifier)) {
                        return self::error('invalid_grant');
                    }
                    $grant = $grants->where('code_hash', hash('sha256', $code))->first();
                    $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
                    if (!$grant || $grant->resource !== self::resource() || $grant->api_key_id !== null
                        || $request->post('redirect_uri') !== $grant->redirect_uri || !hash_equals($grant->challenge, $challenge)) {
                        return self::error('invalid_grant');
                    }

                    $user = User::query()->lockForUpdate()->findOrFail($grant->user_id);
                    if ($user->apiKeys()->count() >= 25) {
                        return self::error('access_denied');
                    }
                    $key = $user->apiKeys()->make();
                    $key->key_type = ApiKey::TYPE_ACCOUNT;
                    $key->identifier = 'mcp_' . Str::random(ApiKey::IDENTIFIER_LENGTH - 4);
                    $key->memo = 'MCP OAuth · ' . parse_url($grant->redirect_uri, PHP_URL_HOST);
                    $key->allowed_ips = [];
                    break;

                case 'refresh_token':
                    $refresh = $request->post('refresh_token');
                    $id = $this->refreshId($refresh);
                    $grant = $id ? $grants->find($id) : null;
                    if (!$grant || !$grant->api_key_id || $grant->resource !== self::resource()) {
                        return self::error('invalid_grant');
                    }
                    $key = ApiKey::find($grant->api_key_id);
                    if (!$key || !hash_equals($grant->refresh_hash, hash('sha256', $refresh))) {
                        // A previously issued refresh token was reused. Revoke the whole connection.
                        $key?->delete();

                        return self::error('invalid_grant');
                    }
                    break;

                default:
                    return self::error('unsupported_grant_type');
            }

            $secret = Str::random(64);
            $key->token = hash('sha256', $secret);
            $key->expires_at = now()->addSeconds(self::LIFETIME);
            $key->saveOrFail();

            // Authenticated encryption identifies the grant even after a token has been rotated.
            $refresh = Crypt::encryptString('mcp-refresh:' . $grant->id . ':' . Str::random(48));
            DB::table('mcp_oauth_grants')->where('id', $grant->id)->update([
                'api_key_id' => $key->id,
                'refresh_hash' => hash('sha256', $refresh),
                'expires_at' => now()->addDays(30),
            ]);

            return response()->json([
                'access_token' => $key->identifier . $secret,
                'token_type' => 'Bearer',
                'expires_in' => self::LIFETIME,
                'refresh_token' => $refresh,
                'scope' => 'mcp',
                'resource' => $grant->resource,
            ], 200, self::NO_STORE);
        }, 3);
    }

    private function refreshId(mixed $token): ?int
    {
        if (!is_string($token) || strlen($token) > 2048) {
            return null;
        }
        try {
            $value = Crypt::decryptString($token);
        } catch (DecryptException) {
            return null;
        }

        return preg_match('/^mcp-refresh:(\d+):[a-zA-Z0-9]{48}$/D', $value, $parts) ? (int) $parts[1] : null;
    }

    public function revoke(Request $request): JsonResponse
    {
        $client = $this->client($request);
        if (!$client) {
            return self::error('invalid_client');
        }
        $token = $request->post('token');
        if (!is_string($token)) {
            return self::error('invalid_request');
        }

        $grants = DB::table('mcp_oauth_grants')->where('client_id', $client);
        if ($id = $this->refreshId($token)) {
            $grants->where('id', $id)->where('refresh_hash', hash('sha256', $token));
        } elseif (str_starts_with($token, 'mcp_')) {
            $key = ApiKey::where('identifier', substr($token, 0, ApiKey::IDENTIFIER_LENGTH))->first();
            if (!$key || !hash_equals($key->token, hash('sha256', substr($token, ApiKey::IDENTIFIER_LENGTH)))) {
                return response()->json([], 200, self::NO_STORE);
            }
            $grants->where('api_key_id', $key->id);
        } else {
            return response()->json([], 200, self::NO_STORE);
        }

        ApiKey::whereIn('id', $grants->select('api_key_id'))->delete();

        return response()->json([], 200, self::NO_STORE);
    }

    public static function prune(): void
    {
        $expired = DB::table('mcp_oauth_grants')->where('expires_at', '<=', now());
        ApiKey::whereIn('id', (clone $expired)->select('api_key_id'))->delete();
        $expired->whereNull('api_key_id')->delete();

        DB::table('mcp_oauth_clients')->where('created_at', '<', now()->subDays(30))
            ->whereNotIn('id', DB::table('mcp_oauth_grants')->select('client_id'))->delete();
    }
}

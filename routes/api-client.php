<?php

// Modified by Crabodactyl.
use Illuminate\Http\Request;
use Pterodactyl\Models\ApiKey;
use Illuminate\Support\Facades\Route;
use Pterodactyl\Http\Controllers\Api\Client;
use Pterodactyl\Http\Middleware\Activity\ServerSubject;
use Pterodactyl\Http\Middleware\Activity\AccountSubject;
use Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra;
use Pterodactyl\Http\Middleware\RequireTwoFactorAuthentication;
use Pterodactyl\Http\Middleware\Api\Client\Server\ResourceBelongsToServer;
use Pterodactyl\Http\Middleware\Api\Client\Server\AuthenticateServerAccess;

/*
|--------------------------------------------------------------------------
| Client Control API
|--------------------------------------------------------------------------
|
| Endpoint: /api/client
|
*/

Route::get('/', [Client\ClientController::class, 'index'])->name('api:client.index');
Route::put('/servers/order', [Client\ClientController::class, 'updateOrder'])->name('api:client.servers.order');
Route::get('/permissions', [Client\ClientController::class, 'permissions']);
Route::get('/mcp/context', function (Request $request) {
    abort_unless($request->server->get('MCP_INTERNAL') === '1', 404);
    $key = $request->user()->currentAccessToken();
    abort_unless($key instanceof ApiKey && (int) $key->key_type === ApiKey::TYPE_ACCOUNT, 403);

    return response()->json(['url' => config('app.url'), 'oauth' => str_starts_with($key->identifier, 'mcp_')]);
});
Route::get('/version', function () {
    return response()->json(['version' => config('app.version')]);
});

Route::prefix('/nests')->group(function () {
    Route::get('/', [Client\Nests\NestController::class, 'index'])->name('api:client.nests');
    Route::get('/{nest}', [Client\Nests\NestController::class, 'view'])->name('api:client.nests.view');
});

Route::prefix('/account')->middleware(AccountSubject::class)->group(function () {
    Route::prefix('/')->withoutMiddleware(RequireTwoFactorAuthentication::class)->group(function () {
        Route::get('/', [Client\AccountController::class, 'index'])->name('api:client.account');
        Route::get('/two-factor', [Client\TwoFactorController::class, 'index']);
        Route::post('/two-factor', [Client\TwoFactorController::class, 'store']);
        Route::post('/two-factor/disable', [Client\TwoFactorController::class, 'delete']);
    });

    // Tight rate limit so the email-change endpoint can't be used to enumerate which
    // addresses are registered on the panel (the "email already in use" validation error
    // is an existence oracle). (GHSA-j7f5-gfqm-pcx3)
    Route::put('/email', [Client\AccountController::class, 'updateEmail'])->middleware('throttle:5,1')->name('api:client.account.update-email');
    Route::put('/password', [Client\AccountController::class, 'updatePassword'])->name('api:client.account.update-password');

    Route::get('/activity', Client\ActivityLogController::class)->name('api:client.account.activity');

    Route::get('/api-keys', [Client\ApiKeyController::class, 'index']);
    Route::post('/api-keys', [Client\ApiKeyController::class, 'store']);
    Route::delete('/api-keys/{identifier}', [Client\ApiKeyController::class, 'delete']);

    Route::prefix('/ssh-keys')->group(function () {
        Route::get('/', [Client\SSHKeyController::class, 'index']);
        Route::post('/', [Client\SSHKeyController::class, 'store']);
        Route::post('/remove', [Client\SSHKeyController::class, 'delete']);
    });
});

/*
|--------------------------------------------------------------------------
| Client Control API
|--------------------------------------------------------------------------
|
| Endpoint: /api/client/servers/{server}
|
*/

Route::group([
    'prefix' => '/servers/{server}',
    'middleware' => [
        ServerSubject::class,
        AuthenticateServerAccess::class,
        ResourceBelongsToServer::class,
    ],
], function () {
    Route::get('/', [Client\ServerController::class, 'index'])->name('api.client.servers.view');
    Route::get('/resources', [Client\ServerController::class, 'resources'])->name('api.client.servers.resources');
});



/*
|--------------------------------------------------------------------------
| Client Control API(Elytra)
|--------------------------------------------------------------------------
|
| Endpoint: /api/client/servers/elytra/{server}
|
*/
Route::group([
    'prefix' => 'servers/elytra/',
], function () {
    require __DIR__ . '/servers/elytra.php';
});

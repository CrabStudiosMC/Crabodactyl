<?php

use Illuminate\Support\Facades\Route;
use Pterodactyl\Http\Middleware\BeginMcpAuthorisation;
use Pterodactyl\Http\Controllers\McpOAuthController;
use Pterodactyl\Http\Middleware\RequireTwoFactorAuthentication;

Route::controller(McpOAuthController::class)->group(function () {
    Route::get('/.well-known/oauth-protected-resource', 'resource');
    Route::get('/.well-known/oauth-protected-resource/mcp', 'resource');
    Route::get('/.well-known/oauth-authorization-server', 'metadata');
    Route::get('/api/client/mcp/challenge', 'challenge');

    Route::post('/oauth/register', 'register')->middleware('throttle:20,1,mcp-register');
    Route::post('/oauth/token', 'token')->middleware('throttle:120,1,mcp-token');
    Route::post('/oauth/revoke', 'revoke')->middleware('throttle:60,1,mcp-revoke');

    Route::middleware([BeginMcpAuthorisation::class, 'web', 'auth.session', RequireTwoFactorAuthentication::class])->group(function () {
        Route::get('/oauth/authorize', 'consent')->middleware('throttle:30,1,mcp-consent');
        Route::post('/oauth/authorize', 'decide')->middleware(['auth', 'throttle:15,1,mcp-approve'])->block();
    });
});

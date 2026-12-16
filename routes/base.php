<?php

// Modified by Crabodactyl.
use Illuminate\Support\Facades\Route;
use Pterodactyl\Http\Controllers\Base;
use Pterodactyl\Http\Middleware\RequireTwoFactorAuthentication;

Route::get('/', [Base\IndexController::class, 'index'])->name('index')->fallback();
Route::prefix('/account/passkeys')->middleware('auth')->controller(Base\PasskeyController::class)->group(function () {
  Route::get('/', 'index')->name('passkeys.index');
  Route::post('/options', 'options')->middleware('throttle:5,1')->name('passkeys.options');
  Route::post('/', 'store')->block()->name('passkeys.store');
  Route::patch('/{id}', 'rename')->whereNumber('id')->name('passkeys.rename');
  Route::delete('/{id}', 'destroy')->whereNumber('id')->middleware('throttle:5,1')->name('passkeys.destroy');
});

Route::get('/account', [Base\IndexController::class, 'index'])
  ->withoutMiddleware(RequireTwoFactorAuthentication::class)
  ->name('account');

Route::get('/locales/locale.json', Base\LocaleController::class)
  ->withoutMiddleware(['auth', RequireTwoFactorAuthentication::class])
  ->where('namespace', '.*');

Route::get('/{react}', [Base\IndexController::class, 'index'])
  ->where('react', '^(?!(\/)?(api|auth|admin|daemon)).+');

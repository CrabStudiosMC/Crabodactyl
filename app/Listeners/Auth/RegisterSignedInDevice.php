<?php

namespace Pterodactyl\Listeners\Auth;

use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Illuminate\Auth\Events\Login;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie;
use Pterodactyl\Models\SignedInDevice;

class RegisterSignedInDevice
{
    public function __construct(private Request $request)
    {
    }

    public function handle(Login $event): void
    {
        // Laravel also fires Login when restoring a remembered sign-in. A revoked
        // device must never receive a replacement record through that path.
        if ($event->guard !== 'web' || Auth::guard('web')->viaRemember()) {
            return;
        }

        $remember = Cookie::queued(Auth::guard('web')->getRecallerName());
        $device = SignedInDevice::create([
            'user_id' => $event->user->getAuthIdentifier(),
            'ip_address' => $this->request->ip(),
            'user_agent' => Str::substr($this->request->userAgent() ?? '', 0, 512),
            'last_activity' => now(),
            'remember_until' => $remember?->getExpiresTime(),
        ]);

        $this->request->session()->put(SignedInDevice::SESSION_KEY, $device->id);
        if ($remember) {
            Cookie::queue(Cookie::forever(SignedInDevice::SESSION_KEY, $device->id));
        }
    }
}

<?php

namespace Pterodactyl\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie;
use Pterodactyl\Models\SignedInDevice;

class CheckSignedInDevice
{
    public function handle(Request $request, Closure $next): mixed
    {
        $guard = Auth::guard('web');
        $session = $request->hasSession() ? $request->session() : null;
        if (!$session?->has($guard->getName()) && !$request->hasCookie($guard->getRecallerName())) {
            return $next($request);
        }

        // The client API uses the encrypted remember cookie without starting a
        // Laravel session. Both paths must enforce the same revocation decision.
        $user = $guard->user();
        if (!$user) {
            return $next($request);
        }

        $id = $guard->viaRemember()
            ? $request->cookie(SignedInDevice::SESSION_KEY)
            : $session?->get(SignedInDevice::SESSION_KEY);
        $device = SignedInDevice::activeFor($user->id)->find($id);

        if (!$device || ($guard->viaRemember() && !$device->remember_until?->isFuture())) {
            $guard->logoutCurrentDevice();
            $session?->invalidate();
            Cookie::expire(SignedInDevice::SESSION_KEY);

            return $next($request);
        }

        $session?->put(SignedInDevice::SESSION_KEY, $device->id);
        if ($device->last_activity->lt(now()->subMinute()) || $device->ip_address !== $request->ip()) {
            $device->update(['last_activity' => now(), 'ip_address' => $request->ip()]);
        }

        return $next($request);
    }
}

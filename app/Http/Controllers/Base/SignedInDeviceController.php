<?php

namespace Pterodactyl\Http\Controllers\Base;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Models\SignedInDevice;

class SignedInDeviceController
{
    public function index(Request $request): JsonResponse
    {
        $current = $request->session()->get(SignedInDevice::SESSION_KEY);
        $devices = SignedInDevice::activeFor($request->user()->id)
            ->latest('last_activity')
            ->get(['id', 'user_agent', 'ip_address', 'last_activity'])
            ->map(fn (SignedInDevice $device) => [
                'id' => $device->id,
                'current' => $device->id === $current,
                'user_agent' => $device->user_agent,
                'ip_address' => $device->ip_address,
                'last_activity' => $device->last_activity->toIso8601String(),
            ])->sortByDesc('current')->values();

        return response()->json($devices)->header('Cache-Control', 'private, no-store');
    }

    public function destroy(Request $request, ?string $device = null): Response
    {
        $current = $request->session()->get(SignedInDevice::SESSION_KEY);
        abort_unless($current, 403);

        $others = SignedInDevice::activeFor($request->user()->id)->whereKeyNot($current);
        if ($device !== null) {
            abort_unless($others->whereKey($device)->delete(), 404);
        } else {
            $others->delete();
        }

        return response()->noContent();
    }
}

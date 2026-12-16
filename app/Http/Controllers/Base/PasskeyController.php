<?php

namespace Pterodactyl\Http\Controllers\Base;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\JsonResponse;
use Laravel\Passkeys\Support\WebAuthn;
use Webauthn\Exception\WebauthnException;
use Laravel\Passkeys\Actions\StorePasskey;
use Laravel\Passkeys\Actions\DeletePasskey;
use Pterodactyl\Http\Controllers\Controller;
use Laravel\Passkeys\Exceptions\InvalidPasskeyException;
use Laravel\Passkeys\Actions\GenerateRegistrationOptions;
use Laravel\Passkeys\Http\Requests\PasskeyRegistrationRequest;

class PasskeyController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $keys = $request->user()->passkeys()->latest('id')->get(['id', 'name', 'last_used_at']);

        return response()->json($keys->withoutAppends())->header('Cache-Control', 'private, no-store');
    }

    public function options(Request $request, GenerateRegistrationOptions $generate): JsonResponse
    {
        $request->validate(['password' => 'required|string|current_password']);

        $options = $generate($request->user());
        $request->session()->put([
            'passkey.registration_options' => WebAuthn::toJson($options),
            'passkey.registration_expires' => now()->addMinutes(2)->timestamp,
        ]);

        return response()->json(WebAuthn::toBrowserArray($options));
    }

    public function store(PasskeyRegistrationRequest $request, StorePasskey $store): JsonResponse
    {
        $options = $request->registrationOptions();
        $user = $request->user();
        if ($request->session()->pull('passkey.registration_expires') <= now()->timestamp
            || $options->user->id !== $user->getPasskeyUserHandle()) {
            throw InvalidPasskeyException::make('Passkey registration expired. Please try again.');
        }

        try {
            $key = $store($user, $request->input('name'), $request->credential(), $options);
        } catch (WebauthnException) {
            throw InvalidPasskeyException::make('Unable to register this passkey. Please try again.');
        }

        return response()->json($key->only(['id', 'name', 'last_used_at']), 201);
    }

    public function rename(Request $request, int $id): Response
    {
        $data = $request->validate(['name' => 'required|string|max:255']);
        $request->user()->passkeys()->findOrFail($id)->update($data);

        return response()->noContent();
    }

    public function destroy(Request $request, int $id, DeletePasskey $delete): Response
    {
        $request->validate(['password' => 'required|string|current_password']);
        $user = $request->user();
        $delete($user, $user->passkeys()->findOrFail($id));

        return response()->noContent();
    }
}

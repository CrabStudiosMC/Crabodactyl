<?php

namespace Pterodactyl\Http\Controllers;

use Illuminate\Support\Arr;
use Illuminate\Http\Request;
use Pterodactyl\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Services\Setup\FirstRun;
use Pterodactyl\Services\Setup\PanelDatabase;
use Pterodactyl\Services\Setup\PanelServices;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Services\Eggs\EggCatalogue;
use Pterodactyl\Services\Users\UserCreationService;
use Pterodactyl\Repositories\Eloquent\SettingsRepository;
use Pterodactyl\Http\Requests\Admin\Settings\BaseSettingsFormRequest;

class SetupController extends Controller
{
    public function index()
    {
        if (!FirstRun::pending()) {
            return redirect('/');
        }

        return response()->view('templates.base.core')->header('Cache-Control', 'no-store');
    }

    public function verify(Request $request): JsonResponse
    {
        $input = $request->validate(['key' => 'required|string|size:24']);
        $digest = hash('sha256', $input['key']);
        if (!FirstRun::authorised($digest)) {
            throw ValidationException::withMessages(['key' => 'This setup key is invalid or has expired. Generate a new key on the server.']);
        }

        $request->session()->regenerate();
        $request->session()->put('setup.claim', $digest);

        return $this->settings($request);
    }

    public function database(Request $request): JsonResponse
    {
        $digest = $request->session()->get('setup.claim', '');
        abort_unless(PanelDatabase::pending() && FirstRun::authorised($digest), 403);

        $rules = ['driver' => 'required|string|in:sqlite,mysql,pgsql'];
        if ($request->input('driver') !== 'sqlite') {
            $rules += [
                'host' => ['required', 'string', 'max:253', 'regex:/\A[a-zA-Z0-9_.:-]+\z/'],
                'port' => 'required|integer|between:1,65535',
                'database' => ['required', 'string', 'max:64', 'regex:/\A[a-zA-Z0-9_-]+\z/'],
                'username' => 'required|string|max:128',
                'password' => 'nullable|string|max:1024',
            ];
        }
        $input = $request->validate($rules);
        if ($input['driver'] !== 'sqlite') {
            $input['password'] ??= '';
        }

        $test = $request->routeIs('setup.database.test');
        PanelDatabase::prepare($input, $digest, $test);

        return $test ? response()->json(['ok' => true, 'driver' => config('database.default')]) : $this->settings($request);
    }

    private function settings(Request $request): JsonResponse
    {
        return response()->json([
            'database' => PanelDatabase::summary(),
            'advanced' => PanelServices::current(),
            'name' => config('app.name'),
            'url' => config('pterodactyl.load_environment_only') ? config('app.url') : $request->getSchemeAndHttpHost(),
            'timezone' => config('app.timezone'),
            'timezones' => timezone_identifiers_list(),
            'environment_only' => config('pterodactyl.load_environment_only'),
        ])->header('Cache-Control', 'no-store');
    }

    public function advanced(Request $request): JsonResponse
    {
        abort_unless(!PanelDatabase::pending() && FirstRun::authorised($request->session()->get('setup.claim', '')), 403);
        PanelServices::validate($request);

        return response()->json(['ok' => true]);
    }

    public function catalogue(Request $request, EggCatalogue $catalogue): JsonResponse
    {
        abort_unless(!PanelDatabase::pending() && FirstRun::authorised($request->session()->get('setup.claim', '')), 403);

        return response()->json(['entries' => array_map(fn ($egg) => Arr::except($egg, 'url'), $catalogue->entries())]);
    }

    public function install(Request $request, UserCreationService $users, SettingsRepository $settings): JsonResponse
    {
        $digest = $request->session()->get('setup.claim', '');
        abort_unless(!PanelDatabase::pending() && FirstRun::authorised($digest), 403);

        $rules = Arr::only(User::getRules(), ['email', 'username', 'name_first', 'name_last']);
        $rules['username'] = ['bail', 'required', 'string', ...$rules['username']];
        $rules['password'] = ['required', 'string', 'min:8', 'max:72', 'confirmed'];
        if (!config('pterodactyl.load_environment_only')) {
            $rules['name'] = 'required|string|max:191';
            $rules['url'] = BaseSettingsFormRequest::PANEL_URL_RULES;
            $rules['timezone'] = 'required|string|timezone';
        }

        $input = $request->validate($rules, ['url.regex' => 'Enter a panel URL without a path, credentials, query or fragment.']);
        $services = $request->has('advanced') ? PanelServices::validate($request) : [];
        $user = DB::transaction(function () use ($digest, $input, $users, $settings, $services) {
            abort_unless(!PanelDatabase::pending() && FirstRun::authorised($digest, consume: true), 403);

            if (!config('pterodactyl.load_environment_only')) {
                $settings->set('settings::app:name', $input['name']);
                $settings->set('settings::app:url', rtrim($input['url'], '/'));
                $settings->set('settings::app:timezone', $input['timezone']);
            }

            // Mail may not have been configured on a new installation.
            $user = $users->handle(Arr::only($input, ['email', 'username', 'name_first', 'name_last', 'password']) + [
                'root_admin' => true,
            ], notify: false);
            PanelServices::save($services);

            return $user;
        });

        Cache::forget(SettingsRepository::CACHE_KEY);
        if (!config('pterodactyl.load_environment_only')) {
            // Long-lived workers read database settings only when booting.
            app(\Illuminate\Contracts\Console\Kernel::class)->call('queue:restart');
        }
        $request->session()->forget('setup.claim');
        $request->session()->put('setup.finished_at', time());
        Auth::guard('web')->login($user);
        $request->session()->regenerate();

        PanelServices::transferSession($request, $services);

        return response()->json(['redirect' => '/admin']);
    }
}

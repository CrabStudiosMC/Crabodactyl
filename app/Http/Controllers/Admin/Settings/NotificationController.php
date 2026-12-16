<?php

namespace Pterodactyl\Http\Controllers\Admin\Settings;

use Illuminate\View\View;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\RedirectResponse;
use Prologue\Alerts\AlertsMessageBag;
use Pterodactyl\Http\Controllers\Controller;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Services\Servers\ServerNotifications;
use Pterodactyl\Models\PanelNotificationSubscription as Subscription;

class NotificationController extends Controller
{
    public function __construct(private AlertsMessageBag $alert) {}

    public function index(): View
    {
        return view('admin.settings.notifications', [
            'events' => Subscription::EVENTS,
            'channels' => Subscription::CHANNELS,
            'subscriptions' => Subscription::all()->keyBy('channel'),
        ]);
    }

    public function update(Request $request, string $channel): RedirectResponse
    {
        $data = $request->validate([
            'events' => ['required', 'array', 'list', 'max:' . count(Subscription::EVENTS)],
            'events.*' => ['string', 'distinct', Rule::in(array_keys(Subscription::EVENTS))],
            'endpoint' => $channel === 'email'
                ? ['required', 'string', 'email', 'max:254']
                : ['nullable', 'string', 'max:2048', $channel === 'discord' ? 'url:https' : 'url:http,https'],
        ]);

        DB::transaction(function () use ($data, $channel) {
            $existing = Subscription::where('channel', $channel)->lockForUpdate()->first();
            $endpoint = $data['endpoint'] ?? $existing?->endpoint;
            if ($channel !== 'email') {
                $parts = parse_url($endpoint ?? '');
                $host = trim($parts['host'] ?? '', '[]');
                $publicHost = filter_var($host, FILTER_VALIDATE_IP)
                    ? filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE)
                    : str_contains($host, '.');
                if (!$publicHost || isset($parts['user']) || isset($parts['fragment'])) {
                    throw ValidationException::withMessages(['endpoint' => 'Enter a public webhook URL without credentials or a fragment.']);
                }
            }

            // A no-op save must keep the delivery history and pending retries.
            if ($existing && $existing->endpoint === $endpoint && $existing->events === $data['events']) {
                return;
            }

            // A new identity prevents queued deliveries using superseded settings.
            $existing?->delete();
            Subscription::create([
                'channel' => $channel,
                'endpoint' => $endpoint,
                'events' => $data['events'],
            ]);
        });

        $this->alert->success(Subscription::CHANNELS[$channel] . ' notifications saved for all servers.')->flash();

        return redirect()->route('admin.settings.notifications');
    }

    public function disable(string $channel): RedirectResponse
    {
        Subscription::where('channel', $channel)->delete();
        $this->alert->success(Subscription::CHANNELS[$channel] . ' notifications disabled.')->flash();

        return redirect()->route('admin.settings.notifications');
    }

    public function test(string $channel): RedirectResponse
    {
        $subscription = Subscription::where('channel', $channel)->firstOrFail();
        ServerNotifications::enqueue($subscription, 'test', now()->toAtomString(), null);
        $this->alert->info('Test requested. Refresh to see the latest delivery status.')->flash();

        return redirect()->route('admin.settings.notifications');
    }
}

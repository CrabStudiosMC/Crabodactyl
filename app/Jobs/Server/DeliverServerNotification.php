<?php

namespace Pterodactyl\Jobs\Server;

use Pterodactyl\Jobs\Job;
use Pterodactyl\Models\Server;
use Illuminate\Support\Facades\Mail;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Contracts\Queue\ShouldQueue;
use Symfony\Component\HttpClient\NoPrivateNetworkHttpClient;
use Pterodactyl\Models\PanelNotificationSubscription as Subscription;

class DeliverServerNotification extends Job implements ShouldQueue
{
    use InteractsWithQueue;

    public int $tries = 3;
    public int $timeout = 30;

    public function __construct(
        private int $panelSubscriptionId,
        private string $delivery,
        private string $event,
        private string $timestamp,
        private ?int $serverId,
    ) {
        $this->onQueue('standard');
    }

    public function handle(NoPrivateNetworkHttpClient $client): void
    {
        // Jobs queued before the move to panel settings have only a server subscription ID.
        if (!isset($this->panelSubscriptionId)) {
            return;
        }

        $subscription = Subscription::find($this->panelSubscriptionId);
        if (!$subscription) {
            return;
        }

        $server = $this->serverId === null ? null : Server::find($this->serverId);
        if (!$server && $this->event !== 'test') {
            $this->status('Skipped (server deleted)');
            return;
        }

        $label = $this->event === 'test' ? 'Test notification' : Subscription::EVENTS[$this->event];
        $source = $server ? "$server->name ($server->uuidShort)" : config('app.name');
        $message = "$label · $source · $this->timestamp";
        try {
            if ($subscription->channel === 'email') {
                $sent = Mail::raw($message, fn ($mail) => $mail->to($subscription->endpoint)->subject("$label · $source"));
                $this->status($sent ? 'Accepted by mailer' : 'Mail cancelled');

                return;
            }

            $payload = $subscription->channel === 'discord'
                ? ['content' => $message, 'allowed_mentions' => ['parse' => []]]
                : ['event' => $this->event, 'server' => $server?->uuid, 'timestamp' => $this->timestamp];
            $response = $client->request('POST', $subscription->endpoint, [
                'json' => $payload,
                'max_redirects' => 0,
                'max_duration' => 10,
                'no_proxy' => '*',
                'buffer' => false,
            ]);
            $code = $response->getStatusCode();
            $response->cancel();
            if ($code >= 200 && $code < 300) {
                $this->status("Accepted (HTTP $code)");

                return;
            }
            $reason = "HTTP $code";
            $retry = $code >= 500 || in_array($code, [408, 429], true);
        } catch (\Throwable) {
            // Transport exceptions can contain webhook tokens or recipient details.
            $reason = $subscription->channel === 'email' ? 'mail transport error' : 'unreachable or blocked endpoint';
            $retry = true;
        }

        if ($retry && $this->attempts() < $this->tries) {
            $this->status("Retrying ($reason)");
            $this->release($this->attempts() === 1 ? 30 : 120);
        } else {
            $this->status("Failed ($reason)");
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $this->status('Delivery failed');
    }

    public function status(string $status): void
    {
        // An older retry must not overwrite feedback for a newer event.
        if (!isset($this->panelSubscriptionId)) {
            return;
        }

        Subscription::whereKey($this->panelSubscriptionId)->where('last_delivery', $this->delivery)
            ->update(['last_status' => $status]);
    }
}

<?php

namespace Pterodactyl\Services\Servers;

use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Log;
use Pterodactyl\Models\PanelNotificationDelivery as Delivery;
use Pterodactyl\Jobs\Server\DeliverServerNotification;
use Pterodactyl\Models\PanelNotificationSubscription as Subscription;

class ServerNotifications
{
    public static function publish(int $serverId, string $event, string $source, ?\DateTimeInterface $when = null): void
    {
        $timestamp = ($when ?? now())->format(DATE_ATOM);
        DB::afterCommit(function () use ($serverId, $event, $source, $timestamp) {
            try {
                $subscriptions = Subscription::query()->whereJsonContains('events', $event)->get();
            } catch (\Throwable) {
                Log::warning('Could not load notification subscriptions.', ['server_id' => $serverId, 'event' => $event]);

                return;
            }

            foreach ($subscriptions as $subscription) {
                try {
                    self::enqueue($subscription, $event, $timestamp, $serverId, $source);
                } catch (\Throwable) {
                    // A failure on one channel must not prevent the others from queuing.
                    Log::warning('Could not record notification.', ['subscription_id' => $subscription->id, 'event' => $event]);
                }
            }
        });
    }

    public static function enqueue(Subscription $subscription, string $event, string $timestamp, ?int $serverId, ?string $source = null): void
    {
        // Test requests are independent. Repeated daemon callbacks share a key per destination.
        $source ??= (string) Str::uuid();
        $delivery = Delivery::firstOrCreate([
            'event_key' => hash('sha256', "$subscription->id:$serverId:$event:$source"),
        ], [
            'subscription_id' => $subscription->id,
            'server_id' => $serverId,
            'event' => $event,
            'occurred_at' => $timestamp,
            'retry_at' => now()->timestamp,
        ]);

        if ($delivery->wasRecentlyCreated) {
            $subscription->forceFill([
                'last_delivery' => $delivery->id,
                'last_event' => $event,
                'last_status' => 'Pending',
            ])->save();
            self::submit($delivery);
        }
    }

    public static function retryPending(): void
    {
        Delivery::whereNull('retry_at')->where('updated_at', '<', now()->subDay())->delete();
        $pending = Delivery::where('retry_at', '<=', now()->timestamp)->orderBy('retry_at')->limit(100)->get();
        foreach ($pending as $delivery) {
            self::submit($delivery);
        }
    }

    private static function submit(Delivery $delivery): void
    {
        // Claim the submission atomically. A failed or interrupted push becomes eligible again.
        $now = now()->timestamp;
        if (!Delivery::whereKey($delivery->id)->where('retry_at', '<=', $now)->update(['retry_at' => $now + 60])) {
            return;
        }

        $job = new DeliverServerNotification($delivery->subscription_id, $delivery->id, $delivery->event, $delivery->occurred_at, $delivery->server_id);
        $job->status('Queued');
        try {
            if (config('queue.default') === 'sync') {
                $job->onConnection('database');
            }
            Bus::dispatch($job);
        } catch (\Throwable) {
            $job->status('Queue unavailable, retrying');

            return;
        }

        Delivery::whereKey($delivery->id)->update(['retry_at' => null]);
    }
}

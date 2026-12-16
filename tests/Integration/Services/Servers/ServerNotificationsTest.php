<?php

namespace Pterodactyl\Tests\Integration\Services\Servers;

use Illuminate\Support\Str;
use Illuminate\Support\Facades\Bus;
use Pterodactyl\Models\PanelNotificationDelivery;
use Pterodactyl\Services\Servers\ServerNotifications;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Pterodactyl\Jobs\Server\DeliverServerNotification;
use Pterodactyl\Models\PanelNotificationSubscription;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class ServerNotificationsTest extends IntegrationTestCase
{
    use DatabaseTransactions;

    public function testOnlyTheFailedChannelIsResubmittedAfterAQueueOutage(): void
    {
        $event = 'backup.failed';
        $source = (string) Str::uuid();
        $server = random_int(1, 1000000);
        foreach (['webhook', 'discord'] as $channel) {
            PanelNotificationSubscription::create([
                'channel' => $channel,
                'events' => [$event],
                'endpoint' => 'https://' . Str::random(12) . '.invalid',
            ]);
        }

        $attempts = [];
        Bus::shouldReceive('dispatch')->andReturnUsing(function (DeliverServerNotification $job) use (&$attempts) {
            $attempts[] = $job;
            if (count($attempts) === 1) {
                throw new \RuntimeException('Queue unavailable');
            }

            return count($attempts);
        });

        ServerNotifications::publish($server, $event, $source);
        ServerNotifications::publish($server, $event, $source);
        ServerNotifications::retryPending();
        $this->assertCount(2, $attempts);
        $this->assertSame(1, PanelNotificationDelivery::whereNotNull('retry_at')->count());

        $this->travel(1)->minute();
        ServerNotifications::retryPending();
        ServerNotifications::retryPending();
        $this->assertCount(3, $attempts);
        $this->assertEquals($attempts[0], $attempts[2]);
        $this->assertSame(0, PanelNotificationDelivery::whereNotNull('retry_at')->count());
    }
}

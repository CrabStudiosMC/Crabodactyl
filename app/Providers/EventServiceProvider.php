<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Providers;

use Pterodactyl\Models\User;
use Illuminate\Auth\Events\Login;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\EggVariable;
use Pterodactyl\Models\ServerTransfer;
use Pterodactyl\Observers\UserObserver;
use Pterodactyl\Observers\SubuserObserver;
use Pterodactyl\Observers\EggVariableObserver;
use Pterodactyl\Services\Servers\ServerNotifications;
use Pterodactyl\Listeners\Auth\AuthenticationListener;
use Pterodactyl\Listeners\Auth\RegisterSignedInDevice;
use Pterodactyl\Events\Server\Installed as ServerInstalledEvent;
use Pterodactyl\Notifications\ServerInstalled as ServerInstalledNotification;
use Illuminate\Foundation\Support\Providers\EventServiceProvider as ServiceProvider;

class EventServiceProvider extends ServiceProvider
{
    /**
     * The event to listener mappings for the application.
     */
    protected $listen = [
        Login::class => [RegisterSignedInDevice::class],
        ServerInstalledEvent::class => [ServerInstalledNotification::class],
    ];

    protected $subscribe = [
        AuthenticationListener::class,
    ];

    /**
     * Register any events for your application.
     */
    public function boot(): void
    {
        parent::boot();

        ElytraJob::updated(function (ElytraJob $job) {
            if (!$job->wasChanged('status') || $job->status !== ElytraJob::STATUS_FAILED) {
                return;
            }

            if ($job->job_type === 'backup_create') {
                ServerNotifications::publish($job->server_id, 'backup.failed', $job->job_data['backup_uuid'] ?? $job->uuid);
            } elseif ($job->job_type === 'backup_integrity' && empty($job->result_data['integrity_status'])) {
                // Failures before a repository was inspected have no health callback.
                ServerNotifications::publish($job->server_id, 'integrity.failed', $job->uuid);
            }
        });

        ServerTransfer::updated(function (ServerTransfer $transfer) {
            if ($transfer->wasChanged('successful') && $transfer->successful !== null) {
                $event = $transfer->successful ? 'transfer.succeeded' : 'transfer.failed';
                ServerNotifications::publish($transfer->server_id, $event, (string) $transfer->id);
            }
        });

        User::observe(UserObserver::class);
        Subuser::observe(SubuserObserver::class);
        EggVariable::observe(EggVariableObserver::class);
    }
}

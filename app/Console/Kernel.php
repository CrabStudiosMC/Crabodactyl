<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Console;

use Pterodactyl\Services\McpOAuth;
use Pterodactyl\Models\ActivityLog;
use Pterodactyl\Jobs\WorkerHeartbeat;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Models\SignedInDevice;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Database\Console\PruneCommand;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;
use Pterodactyl\Services\Servers\ServerNotifications;
use Pterodactyl\Console\Commands\Schedule\ProcessRunnableCommand;
use Pterodactyl\Console\Commands\Schedule\ReapScheduleRunsCommand;
use Pterodactyl\Console\Commands\Maintenance\CheckEggUpdatesCommand;
use Pterodactyl\Console\Commands\Maintenance\RefreshEggCatalogueCommand;
use Pterodactyl\Console\Commands\Maintenance\PruneRusticReposCommand;
use Pterodactyl\Console\Commands\Maintenance\ReconcileElytraJobsCommand;
use Pterodactyl\Console\Commands\Maintenance\PruneOrphanedBackupsCommand;
use Pterodactyl\Console\Commands\Maintenance\CleanServiceBackupFilesCommand;

class Kernel extends ConsoleKernel
{
    /**
     * Register the commands for the application.
     */
    protected function commands(): void
    {
        $this->load(__DIR__ . '/Commands');
    }

    /**
     * Define the application's command schedule.
     */
    protected function schedule(Schedule $schedule): void
    {
        if (config('database.default') === 'setup') {
            return;
        }

        $schedule->call(function () {
            $sentAt = now()->timestamp;
            Cache::put('health:scheduler', $sentAt, now()->addDay());
            if (config('queue.connections.' . config('queue.default') . '.driver') !== 'sync') {
                dispatch(new WorkerHeartbeat($sentAt));
            }
        })->name('Panel heartbeat')->everyMinute();

        // https://laravel.com/docs/10.x/upgrade#redis-cache-tags
        $schedule->call([McpOAuth::class, 'prune'])->name('Prune expired MCP connections')->hourly();
        $schedule->command('cache:prune-stale-tags')->hourly();
        $schedule->call([ServerNotifications::class, 'retryPending'])->name('Retry notification submissions')->everyMinute();

        $schedule->command(ProcessRunnableCommand::class)->everyMinute()->withoutOverlapping();
        $schedule->command(ReapScheduleRunsCommand::class)->everyMinute()->withoutOverlapping();
        $schedule->command(ReconcileElytraJobsCommand::class)->everyMinute()->withoutOverlapping();
        $schedule->command(CleanServiceBackupFilesCommand::class)->daily();
        $schedule->command(CheckEggUpdatesCommand::class)->daily()->withoutOverlapping()->runInBackground();
        $schedule->command(RefreshEggCatalogueCommand::class)->daily()->withoutOverlapping()->runInBackground();

        if (config('backups.prune_age')) {
            $schedule->command(PruneOrphanedBackupsCommand::class)->everyThirtyMinutes();
        }

        $schedule->command(PruneCommand::class, ['--model' => [SignedInDevice::class]])->daily();

        if (config('activity.prune_days')) {
            $schedule->command(PruneCommand::class, ['--model' => [ActivityLog::class]])->daily();
        }

        // Hourly polling keeps the durable second prune pass close to Rustic's
        // one-day grace without ever forcing unsafe immediate pack deletion.
        $schedule->command(PruneRusticReposCommand::class)->hourly()->withoutOverlapping();
    }
}

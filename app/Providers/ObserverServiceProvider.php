<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Providers;

use Pterodactyl\Models\Egg;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\EggVariable;
use Pterodactyl\Models\SessionActivity;
use Pterodactyl\Observers\EggObserver;
use Pterodactyl\Observers\UserObserver;
use Pterodactyl\Observers\SubuserObserver;
use Pterodactyl\Observers\EggVariableObserver;
use Pterodactyl\Observers\SessionActivityObserver;
use Illuminate\Support\ServiceProvider;

class ObserverServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        User::observe(UserObserver::class);
        Subuser::observe(SubuserObserver::class);
        Egg::observe(EggObserver::class);
        EggVariable::observe(EggVariableObserver::class);
        SessionActivity::observe(SessionActivityObserver::class);
    }
}
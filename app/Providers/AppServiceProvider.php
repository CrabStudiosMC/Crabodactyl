<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Providers;

use Pterodactyl\Models;
use Laravel\Passkeys\Passkeys;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\URL;
use Illuminate\Pagination\Paginator;
use Illuminate\Support\Facades\View;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schema;
use Pterodactyl\Services\Setup\PanelDatabase;
use Pterodactyl\Services\Setup\PanelServices;
use Illuminate\Support\ServiceProvider;
use Pterodactyl\Extensions\Themes\Theme;
use Symfony\Component\HttpClient\HttpClient;
use Illuminate\Database\Eloquent\Relations\Relation;
use Symfony\Component\HttpClient\NoPrivateNetworkHttpClient;

class AppServiceProvider extends ServiceProvider
{
  /**
   * Bootstrap any application services.
   */
  public function boot(): void
  {
    Schema::defaultStringLength(191);

    // Version data is only rendered in the admin layout. Deferring the lookup
    // avoids a cache round-trip for every API and client request.
    View::composer('layouts.admin', function ($view) {
      $version = request()->routeIs('admin.index') ? ['version' => config('app.version')] : $this->versionData();

      $view->with('appVersion', $version['version'] ?? 'undefined');
      $view->with('appIsGit', $version['is_git'] ?? false);
    });

    Paginator::useBootstrap();

    // If the APP_URL value is set with https:// make sure we force it here. Theoretically
    // this should just work with the proxy logic, but there are a lot of cases where it
    // doesn't, and it triggers a lot of support requests, so lets just head it off here.
    //
    // @see https://github.com/pterodactyl/panel/issues/3623
    if (Str::startsWith(config('app.url') ?? '', 'https://')) {
      URL::forceScheme('https');
    }

    Relation::enforceMorphMap([
      'allocation' => Models\Allocation::class,
      'api_key' => Models\ApiKey::class,
      'backup' => Models\Backup::class,
      'database' => Models\Database::class,
      'egg' => Models\Egg::class,
      'egg_variable' => Models\EggVariable::class,
      'schedule' => Models\Schedule::class,
      'server' => Models\Server::class,
      'ssh_key' => Models\UserSSHKey::class,
      'task' => Models\Task::class,
      'user' => Models\User::class,
    ]);
  }

  /**
   * Register application service providers.
   */
  public function register(): void
  {
    $this->app->bind(NoPrivateNetworkHttpClient::class, fn () => new NoPrivateNetworkHttpClient(HttpClient::create()));

    // The panel must complete its own two-factor checkpoint before signing in.
    Passkeys::ignoreRoutes();
    Passkeys::useUserModel(Models\User::class);

    PanelDatabase::restore();
    PanelServices::restore();

    // Bound health requests before the settings provider opens any connections.
    $request = $this->app->bound('request') ? request() : null;
    if ($request?->is('health', 'admin')) {
      $database = config('database.default');
      config([
        "database.connections.$database.options." . \PDO::ATTR_TIMEOUT => $database === 'pgsql' ? 2 : 1,
        'database.connections.pgsql.server_options.statement_timeout' => 2000,
      ]);
      ini_set('mysqlnd.net_read_timeout', '1');
      foreach (['default', 'sessions'] as $connection) {
        config([
          "database.redis.$connection.timeout" => 1,
          "database.redis.$connection.read_timeout" => 1,
          "database.redis.$connection.read_write_timeout" => 1,
          "database.redis.$connection.max_retries" => 0,
        ]);
      }
    }

    // Fresh installs must be able to run key:generate before loading encrypted settings.
    if (config('app.key') && !PanelDatabase::pending() && !config('pterodactyl.load_environment_only', false)
      && $this->app->environment() !== 'testing' && !$request?->is('health')) {
      $this->app->register(SettingsServiceProvider::class);
    }

    $this->app->singleton('extensions.themes', function () {
      return new Theme();
    });

  }

  /**
   * Return version information for the footer.
   */
  protected function versionData(): array
  {
    return Cache::remember('git-version', 5, function () {
      if (file_exists(base_path('.git/HEAD'))) {
        $head = explode(' ', file_get_contents(base_path('.git/HEAD')));

        if (array_key_exists(1, $head)) {
          $path = base_path('.git/' . trim($head[1]));
        }
      }

      if (isset($path) && file_exists($path)) {
        return [
          'version' => substr(file_get_contents($path), 0, 8),
          'is_git' => true,
        ];
      }

      return [
        'version' => config('app.version'),
        'is_git' => false,
      ];
    });
  }
}

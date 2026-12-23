<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Providers;

use Psr\Log\LoggerInterface as Log;
use Illuminate\Database\QueryException;
use Illuminate\Support\ServiceProvider;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Contracts\Config\Repository as ConfigRepository;
use Pterodactyl\Contracts\Repository\SettingsRepositoryInterface;

class SettingsServiceProvider extends ServiceProvider
{
  /**
   * An array of configuration keys to override with database values
   * if they exist.
   */
  protected array $keys = [
    'app:name',
    'app:url',
    'app:timezone',
    'app:locale',
    // existing mail keys, etc...
    'pterodactyl:guzzle:timeout',
    'pterodactyl:guzzle:connect_timeout',
    'pterodactyl:console:count',
    'pterodactyl:console:frequency',
    'pterodactyl:auth:2fa_required',
    'pterodactyl:client_features:allocations:enabled',
    'pterodactyl:client_features:allocations:range_start',
    'pterodactyl:client_features:allocations:range_end',
    'pterodactyl:captcha:provider',
    'pterodactyl:captcha:turnstile:site_key',
    'pterodactyl:captcha:turnstile:secret_key',
    'pterodactyl:captcha:hcaptcha:site_key',
    'pterodactyl:captcha:hcaptcha:secret_key',
    'pterodactyl:captcha:recaptcha:site_key',
    'pterodactyl:captcha:recaptcha:secret_key',
  ];


  /**
   * Keys specific to the mail driver that are only grabbed from the database
   * when using the SMTP driver.
   */
  protected array $emailKeys = [
    'mail:mailers:smtp:host',
    'mail:mailers:smtp:port',
    'mail:mailers:smtp:encryption',
    'mail:mailers:smtp:username',
    'mail:mailers:smtp:password',
    'mail:from:address',
    'mail:from:name',
  ];

  /**
   * Keys that are encrypted and should be decrypted when set in the
   * configuration array.
   */
  protected static array $encrypted = [
    'mail:mailers:smtp:password',
    'pterodactyl:captcha:turnstile:secret_key',
    'pterodactyl:captcha:hcaptcha:secret_key',
    'pterodactyl:captcha:recaptcha:secret_key',
  ];

  /**
   * Boot the service provider.
   */
  public function boot(ConfigRepository $config, Encrypter $encrypter, Log $log, SettingsRepositoryInterface $settings): void
  {
    // Only set the email driver settings from the database if we
    // are configured using SMTP as the driver.
    if ($config->get('mail.default') === 'smtp') {
      $this->keys = array_merge($this->keys, $this->emailKeys);
    }

    try {
      // Keep database-backed 2FA requirements in force even if the cache is down.
      $isOverview = $this->app->bound('request') && $this->app->make('request')->is('admin');
      $rows = $isOverview ? \Pterodactyl\Models\Setting::all() : $settings->all();
      $values = $rows->mapWithKeys(function ($setting) {
        return [$setting->key => $setting->value];
      })->toArray();
    } catch (QueryException $exception) {
      $log->notice('A query exception was encountered while trying to load settings from the database: ' . $exception->getMessage());

      return;
    }

    foreach ($this->keys as $key) {
      $configKey = str_replace(':', '.', $key);
      $value = array_get($values, 'settings::' . $key, $config->get($configKey));

      if (in_array($key, ['app:name', 'app:url', 'app:timezone'], true)) {
        $config->set($configKey, $value);
        if ($key === 'app:timezone') {
          date_default_timezone_set($value);
        }
        continue;
      }

      // Persisted settings are strings, while Guzzle requires numeric timeouts.
      if ($key === 'pterodactyl:guzzle:timeout' || $key === 'pterodactyl:guzzle:connect_timeout') {
        $timeout = is_numeric($value) ? (float) $value : null;
        if ($timeout !== null && is_finite($timeout) && $timeout >= 0) {
          $config->set($configKey, $timeout);
        }
        continue;
      }

      if (in_array($key, self::$encrypted)) {
        try {
          $value = $encrypter->decrypt($value);
        } catch (DecryptException $exception) {
        }
      }

      switch (strtolower($value)) {
        case 'true':
        case '(true)':
          $value = true;
          break;
        case 'false':
        case '(false)':
          $value = false;
          break;
        case 'empty':
        case '(empty)':
          $value = '';
          break;
        case 'null':
        case '(null)':
          $value = null;
      }

      $config->set($configKey, $value);
    }
  }

  public static function getEncryptedKeys(): array
  {
    return self::$encrypted;
  }
}

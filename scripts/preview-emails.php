<?php

use Illuminate\Http\Request;
use Illuminate\Config\Repository;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Server;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Application;
use Illuminate\View\ViewServiceProvider;
use Pterodactyl\Notifications\MailTested;
use Pterodactyl\Notifications\AddedToServer;
use Pterodactyl\Notifications\AccountCreated;
use Pterodactyl\Notifications\ServerInstalled;
use Pterodactyl\Notifications\RemovedFromServer;
use Pterodactyl\Notifications\SendPasswordReset;
use Illuminate\Validation\ValidationServiceProvider;
use Illuminate\Translation\TranslationServiceProvider;

$basePath = dirname(__DIR__);
$autoload = getenv('EMAIL_PREVIEW_AUTOLOAD') ?: $basePath . '/vendor/autoload.php';

if (!is_file($autoload)) {
    fwrite(STDERR, "Install Composer dependencies, or set EMAIL_PREVIEW_AUTOLOAD to vendor/autoload.php.\n");
    exit(1);
}

require $autoload;

// Always load this checkout's classes, including when dependencies come from another checkout.
spl_autoload_register(static function (string $class) use ($basePath): void {
    foreach (['Pterodactyl\\', 'Pyrodactyl\\'] as $namespace) {
        if (str_starts_with($class, $namespace)) {
            $path = $basePath . '/app/' . str_replace('\\', '/', substr($class, strlen($namespace))) . '.php';
            if (is_file($path)) {
                require $path;
            }

            return;
        }
    }
}, true, true);

$files = new Filesystem();
$output = $argv[1] ?? $basePath . '/storage/app/email-previews';
$compiled = sys_get_temp_dir() . '/crabodactyl-email-previews-' . bin2hex(random_bytes(8));
$files->ensureDirectoryExists($compiled);
$files->ensureDirectoryExists($output . '/assets/mail');

// Register only the services needed by in-memory models, URLs and Blade. No panel boot or .env.
$app = new Application($basePath);
$app->instance('files', $files);
$app->instance('config', new Repository([
    'app' => [
        'name' => 'Crabodactyl',
        'url' => 'https://panel.crabodactyl.example',
        'locale' => 'en',
        'fallback_locale' => 'en',
    ],
    'view' => [
        'paths' => [$basePath . '/resources/views'],
        'compiled' => $compiled,
    ],
]));
$app->instance('request', Request::create(config('app.url')));
$app->register(TranslationServiceProvider::class);
$app->register(ValidationServiceProvider::class);
$app->register(ViewServiceProvider::class);
$app['router']->get('/', static fn () => '')->name('index');
$app['router']->getRoutes()->refreshNameLookups();
$views = $app['view'];
$views->addNamespace('notifications', $basePath . '/resources/views/vendor/notifications');

$sampleId = bin2hex(random_bytes(3));
$user = new User([
    'name_first' => 'Explorer-' . $sampleId,
    'name_last' => '',
    'username' => 'explorer_' . $sampleId,
    'email' => 'explorer-' . $sampleId . '@mail.example',
]);
$server = new Server();
$server->name = 'Cloudhaven-' . bin2hex(random_bytes(3));
$server->uuidShort = bin2hex(random_bytes(4));
$serverData = ['user' => $user->name, 'name' => $server->name, 'uuidShort' => $server->uuidShort];
$token = bin2hex(random_bytes(32));
$installed = new ServerInstalled();
$installed->user = $user;
$installed->server = $server;

$notifications = [
    ['account-setup', 'Set up your account', 'A new account with a secure link to choose a password.', new AccountCreated($user, $token)],
    ['account-created', 'Account created', 'An account that already has a password, with no setup link.', new AccountCreated($user)],
    ['password-reset', 'Reset your password', 'A requested password reset with an expiring action link.', new SendPasswordReset($token)],
    ['server-added', 'Server access granted', 'An invitation to manage a server as a subuser.', new AddedToServer($serverData)],
    ['server-removed', 'Server access removed', 'Confirmation that access to a server has been removed.', new RemovedFromServer($serverData)],
    ['server-installed', 'Your server is ready', 'Confirmation that installation has finished.', $installed],
    ['mail-test', 'Email delivery test', 'Confirmation that the panel mail configuration is working.', new MailTested($user)],
];

try {
    $emails = [];
    foreach ($notifications as [$id, $name, $description, $notification]) {
        $message = $notification instanceof SendPasswordReset ? $notification->toMail($user) : $notification->toMail();
        $data = $message->data();
        $html = $views->make($message->view[0], $data)->render();
        $text = $views->make($message->view[1], $data)->render();
        $html = str_replace(asset('crabodactyl-mail-logo.png'), 'assets/mail/crabodactyl-logo.png', $html);
        $files->put($output . '/' . $id . '.html', $html);
        $files->put($output . '/' . $id . '.txt', $text);
        $emails[] = [
            'id' => $id,
            'name' => $name,
            'description' => $description,
            'subject' => $message->subject,
            'html' => $id . '.html?v=' . substr(hash('sha256', $html), 0, 12),
            'text' => $id . '.txt?v=' . substr(hash('sha256', $text), 0, 12),
        ];
    }

    $files->copy($basePath . '/public/crabodactyl-mail-logo.png', $output . '/assets/mail/crabodactyl-logo.png');
    $files->put($output . '/index.html', $views->make('previews.emails', compact('emails'))->render());
    fwrite(STDOUT, 'Rendered ' . count($emails) . ' emails and their plain-text versions to ' . $output . "/index.html\n");
} finally {
    $files->deleteDirectory($compiled);
}

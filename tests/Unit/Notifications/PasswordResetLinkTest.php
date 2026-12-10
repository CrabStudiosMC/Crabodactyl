<?php

namespace Pterodactyl\Tests\Unit\Notifications;

use Illuminate\Http\Request;
use Pterodactyl\Models\User;
use Pterodactyl\Tests\TestCase;
use Pterodactyl\Notifications\AccountCreated;
use Pterodactyl\Notifications\SendPasswordReset;

class PasswordResetLinkTest extends TestCase
{
    public function testResetAndAccountSetupLinksUseTheConfiguredPanelUrl(): void
    {
        config(['app.url' => 'https://panel.example.test/games/']);
        $this->app->instance('request', Request::create('https://internal.example.test/auth/password'));

        $user = new User(['email' => 'admin+test@example.test', 'username' => 'admin']);
        $reset = new SendPasswordReset('reset-token');
        $account = new AccountCreated($user, 'reset-token');
        $expected = 'https://panel.example.test/games/auth/password/reset/reset-token?email=admin%2Btest%40example.test';

        $this->assertSame($expected, $reset->toMail($user)->actionUrl);
        $this->assertSame($expected, $account->toMail()->actionUrl);
    }
}

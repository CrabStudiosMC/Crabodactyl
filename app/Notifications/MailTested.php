<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Notifications;

use Pterodactyl\Models\User;
use Illuminate\Notifications\Notification;
use Illuminate\Notifications\Messages\MailMessage;

class MailTested extends Notification
{
    public function __construct(private User $user)
    {
    }

    public function via(): array
    {
        return ['mail'];
    }

    public function toMail(): MailMessage
    {
        return (new MailMessage())
            ->view(['notifications::email', 'notifications::email-plain'], [
                'heading' => 'Mail test successful',
                'preheader' => 'Your panel sent this test email successfully.',
            ])
            ->subject(config('app.name') . ' mail test successful')
            ->greeting('Hello ' . $this->user->name . '!')
            ->line('This test email was sent successfully from ' . config('app.name') . '.')
            ->line('If you can read this, your mail settings are working.');
    }
}

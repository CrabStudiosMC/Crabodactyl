<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Notifications;

use Pterodactyl\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;

class AccountCreated extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * Create a new notification instance.
     */
    public function __construct(public User $user, public ?string $token = null)
    {
    }

    /**
     * Get the notification's delivery channels.
     */
    public function via(): array
    {
        return ['mail'];
    }

    /**
     * Get the mail representation of the notification.
     */
    public function toMail(): MailMessage
    {
        $message = (new MailMessage())
            ->view(['notifications::email', 'notifications::email-plain'], [
                'heading' => 'Account created',
                'preheader' => is_null($this->token) ? 'Your account has been created.' : 'Your account is ready. Set your password to get started.',
                'details' => [
                    'Username' => $this->user->username,
                    'Email' => $this->user->email,
                ],
            ])
            ->subject('Welcome to ' . config('app.name'))
            ->greeting('Hello ' . $this->user->name . '!')
            ->line('An account has been created for you on ' . config('app.name') . '. Here are your account details.');

        if (!is_null($this->token)) {
            $resetUrl = rtrim(config('app.url'), '/') . route('auth.reset', [
                'token' => $this->token,
                'email' => $this->user->email,
            ], absolute: false);

            return $message->action('Set up your account', $resetUrl);
        }

        return $message;
    }
}

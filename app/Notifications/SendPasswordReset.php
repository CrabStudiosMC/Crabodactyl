<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;

class SendPasswordReset extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * Create a new notification instance.
     */
    public function __construct(public string $token)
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
    public function toMail(mixed $notifiable): MailMessage
    {
        return (new MailMessage())
            ->view(['notifications::email', 'notifications::email-plain'], [
                'heading' => 'Reset your password',
                'preheader' => 'A password reset was requested for your account.',
            ])
            ->subject('Reset your ' . config('app.name') . ' password')
            ->line('We received a password reset request for your account. Use the button below to choose a new password.')
            ->action('Reset password', url('/auth/password/reset/' . $this->token . '?email=' . urlencode($notifiable->email)))
            ->line('If you did not request this, you can safely ignore this email.');
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;

class AddedToServer extends Notification implements ShouldQueue
{
    use Queueable;

    public object $server;

    /**
     * Create a new notification instance.
     */
    public function __construct(array $server)
    {
        $this->server = (object) $server;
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
        return (new MailMessage())
            ->view(['notifications::email', 'notifications::email-plain'], [
                'heading' => 'Server access granted',
                'preheader' => 'You now have access to ' . $this->server->name . '.',
                'details' => ['Server name' => $this->server->name],
            ])
            ->subject('You now have access to ' . $this->server->name)
            ->greeting('Hello ' . $this->server->user . '!')
            ->line('You have been added as a subuser for this server. Open it in the panel to see the controls available to you.')
            ->action('Open server', url('/server/' . $this->server->uuidShort));
    }
}

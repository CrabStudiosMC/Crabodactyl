<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;

class RemovedFromServer extends Notification implements ShouldQueue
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
                'heading' => 'Server access removed',
                'preheader' => 'You no longer have subuser access to ' . $this->server->name . '.',
                'details' => ['Server name' => $this->server->name],
            ])
            ->subject('Access removed: ' . $this->server->name)
            ->error()
            ->greeting('Hello ' . $this->server->user . '.')
            ->line('Your subuser access to this server has been removed.')
            ->action('Open panel', route('index'));
    }
}

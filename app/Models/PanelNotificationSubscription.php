<?php

namespace Pterodactyl\Models;

use Illuminate\Database\Eloquent\Model;

class PanelNotificationSubscription extends Model
{
    public const CHANNELS = ['email' => 'Email', 'webhook' => 'HTTP webhook', 'discord' => 'Discord'];

    public const EVENTS = [
        'server.crashed' => 'Server crashed',
        'backup.failed' => 'Backup failed',
        'integrity.failed' => 'Backup integrity check failed',
        'schedule.failed' => 'Schedule failed',
        'transfer.failed' => 'Transfer failed',
        'transfer.succeeded' => 'Transfer succeeded',
    ];

    protected $fillable = ['channel', 'events', 'endpoint'];

    protected $casts = ['events' => 'array', 'endpoint' => 'encrypted'];

    protected $hidden = ['endpoint', 'last_delivery'];
}

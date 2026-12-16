<?php

namespace Pterodactyl\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Concerns\HasUuids;

class PanelNotificationDelivery extends Model
{
    use HasUuids;

    protected $guarded = ['id'];
}

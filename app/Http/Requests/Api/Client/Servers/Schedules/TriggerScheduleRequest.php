<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Schedules;

use Pterodactyl\Models\Permission;

class TriggerScheduleRequest extends ViewScheduleRequest
{
    public function permission(): string
    {
        return Permission::ACTION_SCHEDULE_UPDATE;
    }

    public function authorize(): bool
    {
        return parent::authorize()
            && $this->route('schedule')->userMayRunTasks($this->user(), $this->route('server'));
    }
}

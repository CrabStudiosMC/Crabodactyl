<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Schedules;

use Pterodactyl\Models\Permission;
use Illuminate\Auth\Access\AuthorizationException;

class UpdateScheduleRequest extends StoreScheduleRequest
{
    public function permission(): string
    {
        return Permission::ACTION_SCHEDULE_UPDATE;
    }

    protected function passedValidation(): void
    {
        if ($this->boolean('is_active') && !$this->route('schedule')->userMayRunTasks($this->user(), $this->route('server'))) {
            throw new AuthorizationException();
        }
    }
}

<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Schedules;

use Pterodactyl\Models\Task;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Permission;
use Illuminate\Auth\Access\AuthorizationException;

class StoreTaskRequest extends ViewScheduleRequest
{
    public function permission(): string
    {
        return Permission::ACTION_SCHEDULE_UPDATE;
    }

    protected function passedValidation(): void
    {
        $permission = Task::actionPermission($this->validated('action'), $this->validated('payload'));
        if ($permission === null || $this->user()->cannot($permission, $this->route('server'))) {
            throw new AuthorizationException();
        }
    }

    public function delegatedActorId(Server $server): ?int
    {
        $user = $this->user();

        return $user->root_admin || $server->owner_id === $user->id ? null : $user->id;
    }

    public function rules(): array
    {
        return [
            'action' => 'required|in:command,power,backup',
            'payload' => [
                'required_unless:action,backup',
                'string',
                'nullable',
                function ($attribute, $value, $fail) {
                    if ($this->input('action') === 'power' && !in_array($value, ['start', 'stop', 'restart', 'kill'])) {
                        $fail('The power action must be one of: start, stop, restart, kill.');
                    }
                },
            ],
            'time_offset' => 'required|numeric|min:0|max:900',
            'sequence_id' => 'sometimes|required|numeric|min:1',
            'continue_on_failure' => 'sometimes|required|boolean',
        ];
    }
}

<?php

namespace Pterodactyl\Transformers\Api\Client;

use Pterodactyl\Models\ScheduleRun;

class ScheduleRunTransformer extends BaseClientTransformer
{
    public function getResourceName(): string
    {
        return ScheduleRun::RESOURCE_NAME;
    }

    public function transform(ScheduleRun $model): array
    {
        return [
            'id' => $model->id,
            'status' => $model->status,
            'trigger' => $model->trigger,
            'error_message' => $model->error_message,
            'started_at' => $model->started_at?->toAtomString(),
            'finished_at' => $model->finished_at?->toAtomString(),
        ];
    }
}

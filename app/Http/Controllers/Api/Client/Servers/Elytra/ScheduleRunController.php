<?php

namespace Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Http\Controllers\Api\Client\ClientApiController;
use Pterodactyl\Transformers\Api\Client\ScheduleRunTransformer;
use Pterodactyl\Http\Requests\Api\Client\Servers\Schedules\ViewScheduleRequest;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ScheduleRunController extends ClientApiController
{
    public function index(ViewScheduleRequest $request, Server $server, Schedule $schedule): array
    {
        if ($schedule->server_id !== $server->id) {
            throw new NotFoundHttpException();
        }

        $perPage = min(100, max(1, (int) $request->input('per_page', 25)));

        $runs = ScheduleRun::query()
            ->where('schedule_id', $schedule->id)
            ->orderByDesc('started_at')
            ->paginate($perPage);

        return $this->fractal->collection($runs)
            ->transformWith($this->getTransformer(ScheduleRunTransformer::class))
            ->toArray();
    }
}

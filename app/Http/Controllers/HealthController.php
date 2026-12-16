<?php

namespace Pterodactyl\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Pterodactyl\Services\PanelHealthService;

class HealthController extends Controller
{
    public function __invoke(PanelHealthService $health): JsonResponse
    {
        $healthy = $health->healthy($health->checks());

        return response()->json(
            ['status' => $healthy ? 'healthy' : 'degraded'],
            $healthy ? 200 : 503,
            ['Cache-Control' => 'no-store'],
        );
    }
}

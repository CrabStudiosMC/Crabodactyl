<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Admin;

use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Pagination\Paginator;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Enums\Daemon\Adapters;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\PanelHealthService;
use Pterodactyl\Services\Helpers\SoftwareVersionService;

class BaseController extends Controller
{
    public function index(PanelHealthService $health): Response
    {
        $checks = $health->checks();
        // Cron runs once a minute. Only the installing admin sees this initial wait.
        if (session('setup.finished_at', 0) > time() - 75) {
            foreach (['Scheduler', 'Queue worker'] as $service) {
                if ($checks[$service]['status'] === 'Unavailable') {
                    $checks[$service]['status'] = 'Waiting for first check';
                }
            }
        }

        $statuses = array_column($checks, 'status');

        return response()->view('admin.index', [
            'checks' => $checks,
            'needsEggs' => rescue(fn () => Egg::query()->doesntExist(), false),
            'healthy' => $health->healthy($checks),
            'starting' => !array_diff($statuses, ['Healthy', 'Synchronous', 'Waiting for first check']),
            'nodes' => rescue(fn () => $this->nodes($health)),
            'failures' => rescue(fn () => $this->queueFailures()),
            'jobs' => rescue(fn () => $this->elytraJobs()),
            'backups' => rescue(fn () => $this->backupIntegrity()),
        ])->header('Cache-Control', 'private, no-store');
    }

    public function updates(Request $request, SoftwareVersionService $versions): JsonResponse
    {
        return response()->json($versions->panelUpdate($request->boolean('refresh')))
            ->header('Cache-Control', 'private, no-store');
    }

    private function nodes(PanelHealthService $health): Paginator
    {
        $nodes = Node::query()->orderBy('id')->simplePaginate(5, ['*'], 'nodes')->withQueryString();
        $systems = $health->nodeSystems($nodes->items());

        return $nodes->through(fn (Node $node) => [
            'id' => $node->id,
            'name' => $node->name,
            'maintenance' => $node->isUnderMaintenance(),
            'reachable' => $systems[$node->id]['reachable'],
            'version' => $systems[$node->id]['version'] ?? 'Unavailable',
        ]);
    }

    private function queueFailures(): ?Paginator
    {
        if (!in_array(config('queue.failed.driver'), ['database', 'database-uuids'], true)) {
            return null;
        }

        return DB::connection(config('queue.failed.database'))->table(config('queue.failed.table'))
            ->where('failed_at', '>=', now()->subDay())
            ->latest('id')->simplePaginate(10, ['queue', 'failed_at'], 'failures')->withQueryString();
    }

    private function elytraJobs(): Paginator
    {
        return ElytraJob::query()
            ->where(fn ($query) => $query->where('status', ElytraJob::STATUS_FAILED)
                ->where('updated_at', '>=', now()->subDay()))
            ->orWhere(fn ($query) => $query->whereIn('status', [
                ElytraJob::STATUS_PENDING, ElytraJob::STATUS_SUBMITTED, ElytraJob::STATUS_RUNNING,
            ])->where('updated_at', '<', now()->subMinutes(30))
                ->where(fn ($retry) => $retry->whereNull('next_retry_at')->orWhere('next_retry_at', '<=', now())))
            ->latest('updated_at')->orderByDesc('id')
            ->simplePaginate(10, ['id', 'server_id', 'job_type', 'status', 'updated_at'], 'jobs')->withQueryString();
    }

    private function backupIntegrity(): Paginator
    {
        return Server::query()->without('allocation')
            ->whereNotNull('backup_integrity_status')
            ->orWhere('repository_backup_bytes', '>', 0)
            ->orWhereHas('backupRepositoryStates')
            ->orWhereHas('backups', fn ($query) => $query->where('is_successful', true)->whereIn('disk', Adapters::all_elytra()))
            ->orderByRaw("CASE WHEN backup_integrity_status = 'error' THEN 0 ELSE 1 END")
            ->orderBy('backup_integrity_checked_at')->orderBy('id')
            ->simplePaginate(10, ['id', 'name', 'backup_integrity_status', 'backup_integrity_mode', 'backup_integrity_checked_at'], 'backups')
            ->withQueryString();
    }
}

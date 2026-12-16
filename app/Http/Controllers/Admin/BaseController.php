<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Admin;

use Illuminate\Http\Response;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\Server;
use Illuminate\Http\Client\Pool;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Pagination\Paginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Pterodactyl\Enums\Daemon\Adapters;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\PanelHealthService;
use Pterodactyl\Services\Helpers\SoftwareVersionService;
use Illuminate\Http\Client\Response as NodeResponse;

class BaseController extends Controller
{
    private const MAX_SYSTEM_BYTES = 65536;

    public function index(PanelHealthService $health): Response
    {
        $checks = $health->checks();

        // Keep the overview available if the cache or version service is unavailable.
        $version = rescue(fn () => cache()->get(SoftwareVersionService::VERSION_CACHE_KEY), []);

        return response()->view('admin.index', [
            'donations' => $version['donations'] ?? 'https://liberapay.com/pyro',
            'checks' => $checks,
            'healthy' => $health->healthy($checks),
            'nodes' => rescue(fn () => $this->nodes()),
            'failures' => rescue(fn () => $this->queueFailures()),
            'jobs' => rescue(fn () => $this->elytraJobs()),
            'backups' => rescue(fn () => $this->backupIntegrity()),
        ])->header('Cache-Control', 'private, no-store');
    }

    private function nodes(): Paginator
    {
        $nodes = Node::query()->orderBy('id')->simplePaginate(5, ['*'], 'nodes')->withQueryString();
        $responses = Http::pool(function (Pool $pool) use ($nodes) {
            foreach ($nodes as $node) {
                $token = rescue(fn () => $node->getDecryptedKey(), report: false);
                if ($token) {
                    $pool->as((string) $node->id)->withToken($token)->acceptJson()
                        ->withoutRedirecting()->connectTimeout(1)->timeout(2)
                        ->withOptions([
                            'decode_content' => false,
                            'progress' => static fn ($total, $read) => max($total, $read) > self::MAX_SYSTEM_BYTES,
                        ])
                        ->get($node->getConnectionAddress() . '/api/system');
                }
            }
        });

        return $nodes->through(function (Node $node) use ($responses) {
            $response = $responses[$node->id] ?? null;
            $data = $response instanceof NodeResponse && $response->ok() && strlen($response->body()) <= self::MAX_SYSTEM_BYTES
                ? $response->json() : null;
            $version = $data['version'] ?? null;
            $hasVersion = is_string($version) && trim($version) !== '';

            return [
                'id' => $node->id,
                'name' => $node->name,
                'maintenance' => $node->isUnderMaintenance(),
                'reachable' => $hasVersion || isset($data['os'], $data['architecture']),
                'version' => $hasVersion ? mb_substr($version, 0, 80) : 'Unavailable',
            ];
        });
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

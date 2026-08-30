<?php

namespace Pterodactyl\Http\Controllers\Api\Remote\Backups;

use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;
use Pterodactyl\Services\Backups\BackupIntegrityStatusService;

class BackupIntegrityStatusController extends Controller
{
    public function __construct(private BackupIntegrityStatusService $backupIntegrityStatusService)
    {
    }

    public function update(Request $request, string $uuid): JsonResponse
    {
        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');

        $validated = $request->validate([
            'status' => 'required|in:ok,error',
            'mode' => 'required|string|in:index,subset-5,full',
            'checked_at' => 'required|date',
            'error' => 'nullable|string|max:4000',
        ]);

        /** @var Server $server */
        $server = Server::query()->where('uuid', $uuid)->firstOrFail();
        if ($server->node_id !== $node->id) {
            throw new HttpForbiddenException('You do not have permission to update this server.');
        }

        $this->backupIntegrityStatusService->record(
            $server,
            $validated['status'],
            $validated['mode'],
            CarbonImmutable::parse($validated['checked_at']),
            $validated['error'] ?? null,
        );

        return new JsonResponse([], JsonResponse::HTTP_NO_CONTENT);
    }
}

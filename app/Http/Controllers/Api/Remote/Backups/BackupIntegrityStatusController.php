<?php

namespace Pterodactyl\Http\Controllers\Api\Remote\Backups;

use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Models\Server;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;

class BackupIntegrityStatusController extends Controller
{
    public function update(Request $request, string $uuid): JsonResponse
    {
        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');

        $validated = $request->validate([
            'status' => 'required|in:ok,error',
            'mode' => 'required|string|max:32',
            'checked_at' => 'required|date',
            'error' => 'nullable|string|max:4000',
        ]);

        /** @var Server $server */
        $server = Server::query()->where('uuid', $uuid)->firstOrFail();
        if ($server->node_id !== $node->id) {
            throw new HttpForbiddenException('You do not have permission to update this server.');
        }

        $server->forceFill([
            'backup_integrity_status' => $validated['status'],
            'backup_integrity_mode' => $validated['mode'],
            'backup_integrity_checked_at' => CarbonImmutable::parse($validated['checked_at']),
            'backup_integrity_error' => $validated['status'] === 'error' ? ($validated['error'] ?? null) : null,
        ])->save();

        return new JsonResponse([], JsonResponse::HTTP_NO_CONTENT);
    }
}

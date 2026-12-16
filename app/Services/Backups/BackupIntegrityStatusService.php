<?php

namespace Pterodactyl\Services\Backups;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Servers\ServerNotifications;

class BackupIntegrityStatusService
{
    private const MODE_RANKS = [
        'index' => 1,
        'subset-5' => 2,
        'full' => 3,
    ];

    /**
     * Record an integrity result without allowing a weaker success to erase a
     * stronger assessment. The conditional update keeps the decision atomic
     * when the dedicated health callback and generic job callback race.
     */
    public function record(
        Server $server,
        string $status,
        string $mode,
        CarbonImmutable $checkedAt,
        ?string $error,
    ): bool {
        if (!in_array($status, ['ok', 'error'], true)) {
            throw new \InvalidArgumentException('Invalid backup integrity status.');
        }
        $incomingRank = self::MODE_RANKS[$mode] ?? null;
        if ($incomingRank === null) {
            throw new \InvalidArgumentException('Invalid backup integrity mode.');
        }

        // Existing results are stored as UTC. Query bindings omit the offset.
        $checkedAt = $checkedAt->utc();
        $query = Server::query()
            ->whereKey($server->id)
            ->where(function ($query) use ($checkedAt): void {
                $query->whereNull('backup_integrity_checked_at')
                    ->orWhere('backup_integrity_checked_at', '<=', $checkedAt);
            });

        if ($status === 'ok') {
            $query->where(function ($query) use ($incomingRank): void {
                $query->whereNull('backup_integrity_mode')
                    ->orWhereRaw(
                        "CASE backup_integrity_mode WHEN 'index' THEN 1 WHEN 'subset-5' THEN 2 WHEN 'full' THEN 3 ELSE 0 END <= ?",
                        [$incomingRank],
                    );
            });
        } else {
            // A failure must always turn a previously healthy state red, but a
            // weaker failure cannot replace the stronger unresolved evidence.
            // Otherwise full-fail -> index-fail -> subset-success would make
            // unverified corruption look healthy.
            $query->where(function ($query) use ($incomingRank): void {
                $query->whereNull('backup_integrity_status')
                    ->orWhere('backup_integrity_status', '!=', 'error')
                    ->orWhereNull('backup_integrity_mode')
                    ->orWhereRaw(
                        "CASE backup_integrity_mode WHEN 'index' THEN 1 WHEN 'subset-5' THEN 2 WHEN 'full' THEN 3 ELSE 0 END <= ?",
                        [$incomingRank],
                    );
            });
        }

        $recorded = $query->update([
            'backup_integrity_status' => $status,
            'backup_integrity_mode' => $mode,
            'backup_integrity_checked_at' => $checkedAt,
            'backup_integrity_error' => $status === 'error' ? $error : null,
        ]) === 1;

        if ($recorded && $status === 'error') {
            ServerNotifications::publish($server->id, 'integrity.failed', $mode . ':' . $checkedAt->getTimestamp(), $checkedAt);
        }

        return $recorded;
    }
}

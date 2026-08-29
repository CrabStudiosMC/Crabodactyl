<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        // The original schema indexed daemon IDs but did not make them unique. Resolve safe
        // historical duplicates, or fail before any DDL if two active rows claim one daemon job.
        $this->resolveDuplicateDaemonIdentities();

        Schema::table('elytra_jobs', function (Blueprint $table) {
            $table->unsignedBigInteger('callback_sequence')->nullable()->after('elytra_job_id');
            $table->unsignedInteger('submission_attempts')->default(0)->after('callback_sequence');
            $table->timestampTz('next_retry_at')->nullable()->after('submission_attempts');
            $table->timestampTz('cancel_requested_at')->nullable()->after('next_retry_at');
            $table->unsignedInteger('cancellation_attempts')->default(0)->after('cancel_requested_at');
            $table->index(['status', 'next_retry_at'], 'elytra_jobs_reconciliation_index');
            // A daemon job identity can bind to exactly one durable Panel job.
            // Application-level checks alone cannot close the race between two
            // early callbacks locking different rows.
            $table->unique('elytra_job_id', 'elytra_jobs_daemon_identity_unique');
        });

        $this->terminalizeLegacyInFlightJobs();
    }

    public function down(): void
    {
        Schema::table('elytra_jobs', function (Blueprint $table) {
            $table->dropIndex('elytra_jobs_reconciliation_index');
            $table->dropUnique('elytra_jobs_daemon_identity_unique');
            $table->dropColumn(['callback_sequence', 'submission_attempts', 'next_retry_at', 'cancel_requested_at', 'cancellation_attempts']);
        });
    }

    public function resolveDuplicateDaemonIdentities(): void
    {
        $daemonIds = DB::table('elytra_jobs')
            ->select('elytra_job_id')
            ->whereNotNull('elytra_job_id')
            ->groupBy('elytra_job_id')
            ->havingRaw('COUNT(*) > 1')
            ->orderBy('elytra_job_id')
            ->pluck('elytra_job_id');

        $groups = [];
        $unresolved = [];
        foreach ($daemonIds as $daemonId) {
            $rows = DB::table('elytra_jobs')
                ->where('elytra_job_id', $daemonId)
                ->orderBy('id')
                ->get(['id', 'status']);
            $activeIds = $rows
                ->whereIn('status', ['pending', 'submitted', 'running'])
                ->pluck('id')
                ->values();

            if ($activeIds->count() > 1) {
                $unresolved[] = sprintf(
                    '%s (active row IDs: %s)',
                    json_encode($daemonId, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                    $activeIds->implode(', '),
                );
            }

            $groups[] = (string) $daemonId;
        }

        if ($unresolved !== []) {
            throw new RuntimeException(sprintf('Cannot add the unique Elytra daemon job identity constraint because multiple active Panel rows claim the same identity: %s. Resolve those rows to one canonical active job (or terminalize them) and rerun the migration.', implode('; ', $unresolved)));
        }

        DB::transaction(function () use ($groups): void {
            foreach ($groups as $daemonId) {
                $rows = DB::table('elytra_jobs')
                    ->where('elytra_job_id', $daemonId)
                    ->orderBy('id')
                    ->lockForUpdate()
                    ->get(['id', 'status']);
                if ($rows->count() < 2) {
                    continue;
                }

                $activeRows = $rows->whereIn('status', ['pending', 'submitted', 'running']);
                if ($activeRows->count() > 1) {
                    throw new RuntimeException(sprintf('Elytra daemon job identity %s became assigned to multiple active rows while the lifecycle migration was running. Stop Panel workers, resolve row IDs %s, and rerun the migration.', json_encode($daemonId, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $activeRows->pluck('id')->implode(', ')));
                }

                // Preserve the one active binding when present. Otherwise keep the oldest
                // terminal row and clear only redundant historical references.
                $keeperId = $activeRows->first()->id ?? $rows->first()->id;
                $duplicateIds = $rows->pluck('id')->reject(fn ($id) => $id === $keeperId);

                DB::table('elytra_jobs')->whereIn('id', $duplicateIds)->update(['elytra_job_id' => null]);
            }
        });
    }

    public function terminalizeLegacyInFlightJobs(): void
    {
        $legacyStatuses = ['submitted', 'running'];
        $restoreServerIds = DB::table('elytra_jobs')
            ->where('job_type', 'backup_restore')
            ->whereIn('status', $legacyStatuses)
            ->where('submission_attempts', 0)
            ->distinct()
            ->pluck('server_id');
        $completedAt = now();

        DB::table('elytra_jobs')
            ->whereIn('status', $legacyStatuses)
            ->where('submission_attempts', 0)
            ->update([
                'status' => 'failed',
                'status_message' => 'Legacy Elytra job outcome is unavailable after the durable lifecycle upgrade.',
                'error_message' => 'Backup operation failed during the Elytra lifecycle upgrade. Please contact an administrator for details.',
                'next_retry_at' => null,
                'completed_at' => $completedAt,
                'updated_at' => $completedAt,
            ]);

        foreach ($restoreServerIds as $serverId) {
            $hasActiveRestore = DB::table('elytra_jobs')
                ->where('server_id', $serverId)
                ->where('job_type', 'backup_restore')
                ->whereIn('status', ['pending', 'submitted', 'running'])
                ->exists();

            if (!$hasActiveRestore) {
                DB::table('servers')
                    ->where('id', $serverId)
                    ->where('status', 'restoring_backup')
                    ->update(['status' => null, 'updated_at' => $completedAt]);
            }
        }
    }
};

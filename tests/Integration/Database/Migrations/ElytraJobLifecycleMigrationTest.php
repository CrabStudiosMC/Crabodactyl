<?php

namespace Pterodactyl\Tests\Integration\Database\Migrations;

use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class ElytraJobLifecycleMigrationTest extends IntegrationTestCase
{
    public function testDuplicatePreflightRepairsSafeRowsAndFailsClosedBeforeTouchingAmbiguousRows(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $migration = require database_path('migrations/2026_08_29_000000_add_lifecycle_fields_to_elytra_jobs.php');
        $createdIds = [];

        Schema::table('elytra_jobs', function (Blueprint $table) {
            $table->dropUnique('elytra_jobs_daemon_identity_unique');
        });

        try {
            $oldestTerminal = $this->createJob($server, $user->id, 'safe-terminal', ElytraJob::STATUS_COMPLETED);
            $newestTerminal = $this->createJob($server, $user->id, 'safe-terminal', ElytraJob::STATUS_FAILED);
            $terminalBesideActive = $this->createJob($server, $user->id, 'safe-active', ElytraJob::STATUS_COMPLETED);
            $activeKeeper = $this->createJob($server, $user->id, 'safe-active', ElytraJob::STATUS_RUNNING);
            $createdIds = [
                $oldestTerminal->id,
                $newestTerminal->id,
                $terminalBesideActive->id,
                $activeKeeper->id,
            ];

            $migration->resolveDuplicateDaemonIdentities();

            $this->assertSame('safe-terminal', $oldestTerminal->fresh()->elytra_job_id);
            $this->assertNull($newestTerminal->fresh()->elytra_job_id);
            $this->assertNull($terminalBesideActive->fresh()->elytra_job_id);
            $this->assertSame('safe-active', $activeKeeper->fresh()->elytra_job_id);

            $untouchedFirst = $this->createJob($server, $user->id, 'untouched-safe', ElytraJob::STATUS_COMPLETED);
            $untouchedSecond = $this->createJob($server, $user->id, 'untouched-safe', ElytraJob::STATUS_FAILED);
            $ambiguousFirst = $this->createJob($server, $user->id, 'ambiguous-active', ElytraJob::STATUS_SUBMITTED);
            $ambiguousSecond = $this->createJob($server, $user->id, 'ambiguous-active', ElytraJob::STATUS_RUNNING);
            array_push(
                $createdIds,
                $untouchedFirst->id,
                $untouchedSecond->id,
                $ambiguousFirst->id,
                $ambiguousSecond->id,
            );

            try {
                $migration->resolveDuplicateDaemonIdentities();
                $this->fail('Ambiguous active daemon identities were silently rewritten.');
            } catch (\RuntimeException $exception) {
                $this->assertStringContainsString('ambiguous-active', $exception->getMessage());
                $this->assertStringContainsString((string) $ambiguousFirst->id, $exception->getMessage());
                $this->assertStringContainsString((string) $ambiguousSecond->id, $exception->getMessage());
            }

            // The complete preflight runs before any safe rewrite, so operators never receive a
            // half-mutated database when an unresolved active collision exists.
            $this->assertSame('untouched-safe', $untouchedFirst->fresh()->elytra_job_id);
            $this->assertSame('untouched-safe', $untouchedSecond->fresh()->elytra_job_id);
        } finally {
            DB::table('elytra_jobs')->whereIn('id', $createdIds)->delete();
            Schema::table('elytra_jobs', function (Blueprint $table) {
                $table->unique('elytra_job_id', 'elytra_jobs_daemon_identity_unique');
            });
        }
    }

    public function testLegacyInFlightBackfillFailsRowsButPreservesPendingReconciliation(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $server->update(['status' => Server::STATUS_RESTORING_BACKUP]);
        $legacy = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_restore',
            'job_data' => ['operation' => 'restore'],
            'status' => ElytraJob::STATUS_RUNNING,
            'elytra_job_id' => 'legacy-running-for-migration',
            'submission_attempts' => 0,
        ]);

        $pending = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_restore',
            'job_data' => ['operation' => 'restore'],
            'status' => ElytraJob::STATUS_PENDING,
            'submission_attempts' => 0,
        ]);

        $migration = require database_path('migrations/2026_08_29_000000_add_lifecycle_fields_to_elytra_jobs.php');
        $migration->terminalizeLegacyInFlightJobs();

        $this->assertSame(ElytraJob::STATUS_FAILED, $legacy->fresh()->status);
        $this->assertNotNull($legacy->fresh()->completed_at);
        $this->assertSame(ElytraJob::STATUS_PENDING, $pending->fresh()->status);
        $this->assertSame(Server::STATUS_RESTORING_BACKUP, $server->fresh()->status);

        $pending->delete();
        $server->update(['status' => Server::STATUS_RESTORING_BACKUP]);
        $secondLegacy = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_restore',
            'job_data' => ['operation' => 'restore'],
            'status' => ElytraJob::STATUS_SUBMITTED,
            'elytra_job_id' => 'legacy-submitted-for-migration',
            'submission_attempts' => 0,
        ]);

        $migration->terminalizeLegacyInFlightJobs();

        $this->assertSame(ElytraJob::STATUS_FAILED, $secondLegacy->fresh()->status);
        $this->assertNull($server->fresh()->status);
    }

    private function createJob(Server $server, int $userId, string $daemonId, string $status): ElytraJob
    {
        return ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $userId,
            'job_type' => 'backup_delete',
            'job_data' => ['operation' => 'delete'],
            'status' => $status,
            'elytra_job_id' => $daemonId,
        ]);
    }
}

<?php

namespace Pterodactyl\Tests\Integration\Services\Elytra;

use Mockery as m;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use GuzzleHttp\Psr7\Request;
use Pterodactyl\Models\Node;
use Pterodactyl\Models\User;
use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Contracts\Elytra\Job;
use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ConnectException;
use Pterodactyl\Models\BackupRepositoryState;
use Pterodactyl\Services\Elytra\Jobs\BackupJob;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Exceptions\Http\HttpForbiddenException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;

class ElytraJobLifecycleTest extends IntegrationTestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('activeJobStatusProvider')]
    public function testBackupPruneSubmissionReusesAnActiveJobForTheServer(string $status): void
    {
        [$user, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 9,
        ]);
        $active = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_prune',
            'job_data' => [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_S3,
                'target_prune_generation' => 6,
            ],
            'status' => $status,
            'next_retry_at' => $status === ElytraJob::STATUS_PENDING ? now()->addMinute() : null,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $this->assertSame($active->uuid, $result['job_id']);
        $this->assertSame($status, $result['status']);
        $this->assertSame(6, $active->fresh()->job_data['target_prune_generation']);
        $this->assertSame(1, ElytraJob::query()
            ->where('server_id', $server->id)
            ->where('job_type', 'backup_prune')
            ->count());
    }

    public static function activeJobStatusProvider(): array
    {
        return [
            'pending' => [ElytraJob::STATUS_PENDING],
            'submitted' => [ElytraJob::STATUS_SUBMITTED],
            'running' => [ElytraJob::STATUS_RUNNING],
        ];
    }

    public function testBackupPruneDeduplicationIsScopedToTheRepositoryAdapter(): void
    {
        [$user, $server] = $this->generateTestAccount();
        ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_prune',
            'job_data' => [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
                'target_prune_generation' => 1,
            ],
            'status' => ElytraJob::STATUS_RUNNING,
        ]);
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 2,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andReturn(['job_id' => (string) Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $result['status']);
        $jobData = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail()->job_data;
        $this->assertSame(2, $jobData['target_prune_generation']);
        $this->assertSame('primary', $jobData['prune_phase']);
    }

    public function testBackupPruneSubmissionCreatesANewJobAfterThePreviousJobIsTerminal(): void
    {
        [$user, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 9,
        ]);
        $previous = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_prune',
            'job_data' => [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_S3,
            ],
            'status' => ElytraJob::STATUS_COMPLETED,
            'completed_at' => now(),
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')
            ->with(m::on(fn (Server $value) => $value->is($server)))
            ->andReturnSelf();
        $repository->expects('createJob')
            ->once()
            ->with('backup_prune', m::type('array'), m::type('string'))
            ->andReturn(['job_id' => (string) Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $this->assertNotSame($previous->uuid, $result['job_id']);
        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $result['status']);
        $jobData = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail()->job_data;
        $this->assertSame(9, $jobData['target_prune_generation']);
        $this->assertSame('primary', $jobData['prune_phase']);
        $this->assertSame(2, ElytraJob::query()
            ->where('server_id', $server->id)
            ->where('job_type', 'backup_prune')
            ->count());
    }

    public function testBackupPruneSubmissionCapturesDueFollowUpMarker(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $dueAt = CarbonImmutable::now()->subMinute()->startOfSecond();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 5,
            'pruned_generation' => 5,
            'last_pruned_at' => CarbonImmutable::now()->subDay(),
            'follow_up_prune_due_at' => $dueAt,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andReturn(['job_id' => (string) Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $jobData = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail()->job_data;
        $this->assertSame('follow_up', $jobData['prune_phase']);
        $this->assertSame(5, $jobData['target_prune_generation']);
        $this->assertSame($dueAt->getTimestamp(), $jobData['target_follow_up_due_at']);
    }

    public function testDirtyGenerationTakesPriorityOverAnAlreadyDueFollowUp(): void
    {
        [$user, $server] = $this->generateTestAccount();
        BackupRepositoryState::create([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
            'prune_generation' => 6,
            'pruned_generation' => 5,
            'last_pruned_at' => CarbonImmutable::now()->subDay(),
            'follow_up_prune_due_at' => CarbonImmutable::now()->subMinute(),
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andReturn(['job_id' => (string) Str::uuid()]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
            'operation' => 'prune',
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ], $user);

        $jobData = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail()->job_data;
        $this->assertSame('primary', $jobData['prune_phase']);
        $this->assertArrayNotHasKey('target_follow_up_due_at', $jobData);
        $this->assertSame(6, $jobData['target_prune_generation']);
    }

    public function testBackupSubmissionRetriesTheSameRequestAndPersistedBackupUuidAfterResponseLoss(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $requestIds = [];
        $payloads = [];
        $daemonJobId = (string) Str::uuid();
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->twice()->with(m::on(fn (Server $value) => $value->is($server)))->andReturnSelf();
        $repository->expects('createJob')->twice()->andReturnUsing(function (string $type, array $data, string $requestId) use (&$requestIds, &$payloads, $daemonJobId): array {
            $requestIds[] = $requestId;
            $payloads[] = $data;

            if (count($requestIds) === 1) {
                throw new DaemonConnectionException(new ConnectException('response lost', new Request('POST', 'http://elytra.test/api/jobs')));
            }

            return ['job_id' => $daemonJobId, 'request_id' => $requestId];
        });

        $service = new ElytraJobService($repository);
        $result = $service->submitJob($server, 'backup_create', [
            'operation' => 'create',
            'adapter' => 'rustic_local',
        ], $user);

        $this->assertSame(ElytraJob::STATUS_PENDING, $result['status']);
        $job = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail();
        $persistedData = $job->job_data;
        $this->assertNotEmpty($persistedData['backup_uuid']);
        $sameJob = $service->queueJob($server, 'backup_create', [
            'operation' => 'create',
            'adapter' => 'rustic_local',
        ], $user, $job->uuid);
        $this->assertTrue($sameJob->is($job));
        $this->assertSame($persistedData, $sameJob->job_data);

        $job->update(['next_retry_at' => now()->subSecond()]);
        // IntegrationTestCase intentionally shares its database across service
        // tests, so the global reconciler may also terminalize older test rows.
        // The assertions below prove that this specific pending request was
        // retried and bound without assuming it was the only eligible row.
        $this->assertGreaterThanOrEqual(1, $service->reconcilePendingJobs());

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $job->status);
        $this->assertSame($daemonJobId, $job->elytra_job_id);
        $this->assertSame($persistedData, $job->job_data);
        $this->assertSame([$job->uuid, $job->uuid], $requestIds);
        $this->assertSame($payloads[0], $payloads[1]);
        $this->assertSame($persistedData['backup_uuid'], $payloads[0]['backup_uuid']);
    }

    public function testEarlyCallbackCompletesBeforeCreationResponseWithoutBeingRegressed(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $repository = m::mock(ElytraRepository::class);
        $service = new ElytraJobService($repository);
        $handler = new LifecycleTestJobHandler();
        $service->registerJobHandler($handler);

        $handler->submit = function (Server $_server, ElytraJob $job) use ($service, $server): string {
            $service->updateJobStatus('daemon-early-id', [
                'request_id' => $job->uuid,
                'sequence' => 1,
                'job_type' => LifecycleTestJobHandler::TYPE,
                'status' => ElytraJob::STATUS_COMPLETED,
                'successful' => true,
            ], $server->node);

            return 'daemon-early-id';
        };

        $result = $service->submitJob($server, LifecycleTestJobHandler::TYPE, ['operation' => 'test'], $user);
        $job = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail();

        $this->assertSame(ElytraJob::STATUS_COMPLETED, $result['status']);
        $this->assertSame(ElytraJob::STATUS_COMPLETED, $job->status);
        $this->assertSame('daemon-early-id', $job->elytra_job_id);
        $this->assertSame(1, $handler->completionCalls);
    }

    public function testCompletionSideEffectsRollbackAndTheSameCallbackCanRetry(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $handler->failNextCompletion = true;
        $service->registerJobHandler($handler);
        $job = $this->createLifecycleJob($server, $user);
        $originalBytes = $server->repository_backup_bytes;
        $callback = $this->terminalCallback($job, 10);

        try {
            $service->updateJobStatus($job->elytra_job_id, $callback, $server->node);
            $this->fail('The injected completion failure was not thrown.');
        } catch (\RuntimeException $e) {
            $this->assertSame('injected completion failure', $e->getMessage());
        }

        $job->refresh();
        $server->refresh();
        $this->assertSame(ElytraJob::STATUS_RUNNING, $job->status);
        $this->assertNull($job->callback_sequence);
        $this->assertSame($originalBytes, $server->repository_backup_bytes);

        $service->updateJobStatus($job->elytra_job_id, $callback, $server->node);
        $job->refresh();
        $server->refresh();
        $this->assertSame(ElytraJob::STATUS_COMPLETED, $job->status);
        $this->assertSame(10, $job->callback_sequence);
        $this->assertSame(4242, $server->repository_backup_bytes);
        $this->assertSame(2, $handler->completionCalls);
    }

    public function testDuplicateAndOutOfOrderCallbacksAreNoOps(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $service->registerJobHandler($handler);
        $job = $this->createLifecycleJob($server, $user);

        $service->updateJobStatus($job->elytra_job_id, [
            'request_id' => $job->uuid,
            'sequence' => 5,
            'job_type' => LifecycleTestJobHandler::TYPE,
            'status' => ElytraJob::STATUS_RUNNING,
            'successful' => false,
            'progress' => 50,
        ], $server->node);
        $service->updateJobStatus($job->elytra_job_id, [
            'request_id' => $job->uuid,
            'sequence' => 4,
            'job_type' => LifecycleTestJobHandler::TYPE,
            'status' => ElytraJob::STATUS_RUNNING,
            'successful' => false,
            'progress' => 10,
        ], $server->node);

        $job->refresh();
        $this->assertSame(50, $job->progress);
        $this->assertSame(5, $job->callback_sequence);
        $this->assertNull($job->error_message);

        $callback = $this->terminalCallback($job, 6);
        $service->updateJobStatus($job->elytra_job_id, $callback, $server->node);
        $service->updateJobStatus($job->elytra_job_id, array_merge($callback, ['sequence' => 7]), $server->node);

        $this->assertSame(1, $handler->completionCalls);
        $this->assertSame(6, $job->fresh()->callback_sequence);
    }

    public function testCallbackRejectsMismatchedRequestIdentityAndNode(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $service->registerJobHandler($handler);
        $job = $this->createLifecycleJob($server, $user);

        try {
            $unknownRequest = $this->terminalCallback($job, 1);
            $unknownRequest['request_id'] = (string) Str::uuid();
            $service->updateJobStatus($job->elytra_job_id, $unknownRequest, $server->node);
            $this->fail('An unknown request identity was acknowledged.');
        } catch (HttpException $e) {
            $this->assertSame(503, $e->getStatusCode());
        }

        try {
            $service->updateJobStatus('different-daemon-id', $this->terminalCallback($job, 1), $server->node);
            $this->fail('A mismatched daemon identity was accepted.');
        } catch (HttpException $e) {
            $this->assertSame(503, $e->getStatusCode());
        }

        $foreignNode = Node::factory()->create(['location_id' => $server->node->location_id]);
        $this->expectException(HttpForbiddenException::class);
        $service->updateJobStatus($job->elytra_job_id, $this->terminalCallback($job, 1), $foreignNode);
    }

    public function testCancelledIsTerminalAndLaterCompletionCannotOverwriteIt(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $service->registerJobHandler($handler);
        $job = $this->createLifecycleJob($server, $user);

        $service->updateJobStatus($job->elytra_job_id, [
            'request_id' => $job->uuid,
            'sequence' => 2,
            'job_type' => LifecycleTestJobHandler::TYPE,
            'status' => ElytraJob::STATUS_CANCELLED,
            'successful' => false,
        ], $server->node);
        $service->updateJobStatus($job->elytra_job_id, $this->terminalCallback($job, 3), $server->node);

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_CANCELLED, $job->status);
        $this->assertSame(2, $job->callback_sequence);
        $this->assertSame(1, $handler->completionCalls);
    }

    public function testAcceptedRunningCancellationWaitsForDaemonTerminalOutcome(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $service->registerJobHandler($handler);
        $job = $this->createLifecycleJob($server, $user);

        $response = $service->cancelJob($server, $job->uuid);

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_RUNNING, $job->status);
        $this->assertNotNull($job->cancel_requested_at);
        $this->assertNull($job->completed_at);
        $this->assertSame(0, $handler->completionCalls);
        $this->assertSame(1, $handler->cancelCalls);
        $this->assertSame('Cancellation is pending reconciliation with Elytra.', $response['message']);

        // Execute may have committed just before it observed cancellation. The daemon's
        // completed callback must win and drive all operation-specific side effects.
        $service->updateJobStatus($job->elytra_job_id, $this->terminalCallback($job, 1), $server->node);

        $this->assertSame(ElytraJob::STATUS_COMPLETED, $job->fresh()->status);
        $this->assertSame(1, $handler->completionCalls);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('unsupportedDaemonStatusProvider')]
    public function testUnsupportedOldDaemonFailsWithoutAnAutomaticRetryAndReleasesRestoreState(int $status): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => 'legacy-snapshot',
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andThrow(new DaemonConnectionException(new ClientException(
            'route not found',
            new Request('POST', 'http://elytra.test/api/v2/servers/server/jobs'),
            new Response($status, ['Content-Type' => 'application/json'], '{"error":"unsupported"}'),
        )));
        $service = new ElytraJobService($repository);

        try {
            $service->submitJob($server, 'backup_restore', [
                'operation' => 'restore',
                'backup_uuid' => $backup->uuid,
            ], $user);
            $this->fail('An unsupported daemon response was treated as ambiguous.');
        } catch (DaemonConnectionException $exception) {
            $this->assertSame($status, $exception->getStatusCode());
        }

        $job = ElytraJob::query()->where('server_id', $server->id)->latest('id')->firstOrFail();
        $this->assertSame(ElytraJob::STATUS_FAILED, $job->status);
        $this->assertSame(1, $job->submission_attempts);
        $this->assertNull($job->next_retry_at);
        $this->assertNull($server->fresh()->status);
        $service->reconcilePendingJobs();
        $this->assertSame(ElytraJob::STATUS_FAILED, $job->fresh()->status);
        $this->assertSame(1, $job->fresh()->submission_attempts);
    }

    public static function unsupportedDaemonStatusProvider(): array
    {
        return [
            'route not found' => [404],
            'method not supported' => [405],
            'route not implemented' => [501],
        ];
    }

    public function testRejectedManualBaselinePruneRemainsUnknown(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andThrow(new DaemonConnectionException(new ClientException(
            'prune rejected',
            new Request('POST', 'http://elytra.test/api/v2/servers/server/jobs'),
            new Response(400, ['Content-Type' => 'application/json'], '{"error":"invalid repository"}'),
        )));

        try {
            (new ElytraJobService($repository))->submitJob($server, 'backup_prune', [
                'operation' => 'prune',
                'adapter' => Backup::ADAPTER_RUSTIC_S3,
            ], $user);
            $this->fail('The rejected prune did not throw.');
        } catch (DaemonConnectionException $exception) {
            $this->assertSame(400, $exception->getStatusCode());
        }

        $state = BackupRepositoryState::query()->where([
            'server_id' => $server->id,
            'adapter' => Backup::ADAPTER_RUSTIC_S3,
        ])->firstOrFail();
        $this->assertSame(0, $state->prune_generation);
        $this->assertSame(0, $state->pruned_generation);
        $this->assertFalse($state->hasEstablishedBaseline());
        $this->assertNull($state->follow_up_prune_due_at);
    }

    public function testNeverSubmittedRestoreCancelsLocallyAndRunsRestoreCleanup(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => 'cancel-snapshot',
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');
        $repository->shouldNotReceive('cancelJob');
        $service = new ElytraJobService($repository);
        $job = $service->queueJob($server, 'backup_restore', [
            'operation' => 'restore',
            'backup_uuid' => $backup->uuid,
        ], $user);

        $response = $service->cancelJob($server, $job->uuid);

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_CANCELLED, $job->status);
        $this->assertSame(0, $job->submission_attempts);
        $this->assertNull($job->elytra_job_id);
        $this->assertNotNull($job->completed_at);
        $this->assertNull($server->fresh()->status);
        $this->assertSame('Job cancelled successfully', $response['message']);
    }

    public function testCancellationAfterAnAmbiguousAttemptRecoversTheBindingBeforeCancelling(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $handler = new LifecycleTestJobHandler();
        $handler->submit = fn () => 'recovered-daemon-id';
        $service->registerJobHandler($handler);
        $job = $service->queueJob($server, LifecycleTestJobHandler::TYPE, ['operation' => 'test'], $user);
        $job->update([
            'submission_attempts' => 1,
            'status_message' => 'Waiting to reconcile the Elytra submission.',
        ]);

        $service->cancelJob($server, $job->uuid);

        $job->refresh();
        $this->assertSame(2, $job->submission_attempts);
        $this->assertSame('recovered-daemon-id', $job->elytra_job_id);
        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $job->status);
        $this->assertNotNull($job->cancel_requested_at);
        $this->assertSame(1, $handler->submitCalls);
        $this->assertSame(1, $handler->cancelCalls);
    }

    public function testLegacyRunningRestoreIsTerminalizedAndDoesNotLeaveTheServerStuck(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => 'legacy-running-snapshot',
        ]);
        $server->update(['status' => Server::STATUS_RESTORING_BACKUP]);
        $job = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_restore',
            'job_data' => [
                'operation' => 'restore',
                'backup_uuid' => $backup->uuid,
            ],
            'status' => ElytraJob::STATUS_RUNNING,
            'elytra_job_id' => 'legacy-daemon-job-id',
            'submission_attempts' => 0,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');
        $service = new ElytraJobService($repository);

        $service->reconcilePendingJobs();

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_FAILED, $job->status);
        $this->assertNotNull($job->completed_at);
        $this->assertNull($job->next_retry_at);
        $this->assertNull($server->fresh()->status);
    }

    public function testNewlyPersistedPendingJobStillReconciles(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $daemonJobId = (string) Str::uuid();
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->andReturnSelf();
        $repository->expects('createJob')->once()->andReturnUsing(
            fn (string $type, array $data, string $requestId) => [
                'job_id' => $daemonJobId,
                'request_id' => $requestId,
            ],
        );
        $service = new ElytraJobService($repository);
        $job = $service->queueJob($server, 'backup_create', [
            'operation' => 'create',
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,
        ], $user);

        $this->assertSame(0, $job->fresh()->submission_attempts);
        $service->reconcilePendingJobs();

        $job->refresh();
        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $job->status);
        $this->assertSame(1, $job->submission_attempts);
        $this->assertSame($daemonJobId, $job->elytra_job_id);
    }

    public function testDeleteAllRetryReusesThePersistedTargetListByteForByte(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $first = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_LOCAL,
            'snapshot_id' => 'first-snapshot',
            'checksum' => 'sha1:first',
        ]);
        $second = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => 'second-snapshot',
            'checksum' => 'sha1:second',
        ]);
        $payloads = [];
        $targetsWerePersistedBeforeNetwork = false;
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->twice()->andReturnSelf();
        $repository->expects('createJob')->twice()->andReturnUsing(function (string $type, array $data, string $requestId) use (&$payloads, &$targetsWerePersistedBeforeNetwork): array {
            $payloads[] = json_encode($data, JSON_THROW_ON_ERROR);
            if (count($payloads) === 1) {
                $persisted = ElytraJob::query()->where('uuid', $requestId)->firstOrFail();
                $targetsWerePersistedBeforeNetwork = $persisted->job_data['backups'] === $data['backups'];
                throw new DaemonConnectionException(new ConnectException('response lost', new Request('POST', 'http://elytra.test/api/v2/jobs')));
            }

            return ['job_id' => 'delete-all-daemon-id', 'request_id' => $requestId];
        });
        $service = new ElytraJobService($repository);

        $result = $service->submitJob($server, 'backup_delete_all', ['operation' => 'delete_all'], $user);
        $job = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail();
        $persistedTargets = $job->job_data['backups'];

        $first->update(['snapshot_id' => 'changed-after-first-attempt']);
        $second->delete();
        $newBackup = Backup::factory()->create([
            'server_id' => $server->id,
            'snapshot_id' => 'new-after-first-attempt',
        ]);
        $job->update(['next_retry_at' => now()->subSecond()]);

        $service->reconcilePendingJobs();
        $this->assertTrue($targetsWerePersistedBeforeNetwork);
        $this->assertSame($payloads[0], $payloads[1]);
        $this->assertSame([$first->uuid, $second->uuid], array_column($persistedTargets, 'uuid'));
        $this->assertSame($persistedTargets, $job->fresh()->job_data['backups']);
        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $job->fresh()->status);

        app(BackupJob::class)->processStatusUpdate($job->fresh(), [
            'successful' => true,
        ]);
        $this->assertSoftDeleted('backups', ['id' => $first->id]);
        $this->assertDatabaseHas('backups', ['id' => $newBackup->id, 'deleted_at' => null]);
    }

    public function testDeleteAllCleansFailedLegacyMetadataWithoutSendingItToRustic(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $rustic = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
            'snapshot_id' => str_repeat('a', 64),
        ]);
        $failedLegacy = Backup::factory()->create([
            'server_id' => $server->id,
            'is_successful' => false,
            'completed_at' => null,
            'snapshot_id' => null,
        ]);
        Backup::query()->whereKey($failedLegacy->id)->update(['disk' => 's3']);

        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')->once()->withArgs(fn ($candidate) => $candidate->is($server))->andReturnSelf();
        $repository->expects('createJob')->once()->withArgs(function (string $type, array $data, string $requestId) use ($server, $rustic): bool {
            return $type === 'backup_delete_all'
                && $data['server_id'] === $server->uuid
                && array_column($data['backups'], 'uuid') === [$rustic->uuid]
                && Str::isUuid($requestId);
        })->andReturn(['job_id' => 'legacy-metadata-delete-all']);

        $service = new ElytraJobService($repository);
        $result = $service->submitJob($server, 'backup_delete_all', ['operation' => 'delete_all'], $user);
        $job = ElytraJob::query()->where('uuid', $result['job_id'])->firstOrFail();

        $this->assertSame(
            [$rustic->uuid, $failedLegacy->uuid],
            array_column($job->job_data['backups'], 'uuid'),
        );

        app(BackupJob::class)->processStatusUpdate($job, ['successful' => true]);
        $this->assertSoftDeleted('backups', ['id' => $rustic->id]);
        $this->assertSoftDeleted('backups', ['id' => $failedLegacy->id]);
    }

    private function createLifecycleJob(Server $server, User $user): ElytraJob
    {
        return ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => LifecycleTestJobHandler::TYPE,
            'job_data' => ['operation' => 'test'],
            'status' => ElytraJob::STATUS_RUNNING,
            'elytra_job_id' => (string) Str::uuid(),
        ]);
    }

    private function terminalCallback(ElytraJob $job, int $sequence): array
    {
        return [
            'request_id' => $job->uuid,
            'sequence' => $sequence,
            'job_type' => LifecycleTestJobHandler::TYPE,
            'status' => ElytraJob::STATUS_COMPLETED,
            'successful' => true,
        ];
    }
}

final class LifecycleTestJobHandler implements Job
{
    public const TYPE = 'lifecycle_test';

    public ?\Closure $submit = null;
    public bool $failNextCompletion = false;
    public int $completionCalls = 0;
    public int $cancelCalls = 0;
    public int $submitCalls = 0;

    public static function getSupportedJobTypes(): array
    {
        return [self::TYPE];
    }

    public function getRequiredPermissions(string $operation): array
    {
        return [];
    }

    public function validateJobData(array $jobData): array
    {
        return $jobData;
    }

    public function submitToElytra(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): string
    {
        ++$this->submitCalls;

        return $this->submit !== null ? ($this->submit)($server, $job, $elytraRepository) : (string) Str::uuid();
    }

    public function cancelOnElytra(Server $server, ElytraJob $job, ElytraRepository $elytraRepository): void
    {
        ++$this->cancelCalls;
    }

    public function processStatusUpdate(ElytraJob $job, array $statusData): void
    {
        ++$this->completionCalls;
        $job->server->update(['repository_backup_bytes' => 4242]);

        if ($this->failNextCompletion) {
            $this->failNextCompletion = false;
            throw new \RuntimeException('injected completion failure');
        }
    }

    public function formatJobResponse(ElytraJob $job): array
    {
        return $job->job_data;
    }
}

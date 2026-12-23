<?php

namespace Pterodactyl\Tests\Integration\Services\Elytra;

use Mockery as m;
use Carbon\CarbonImmutable;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\Permission;
use Pterodactyl\Services\Elytra\Jobs\BackupJob;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Repositories\Elytra\ElytraRepository;
use Pterodactyl\Tests\Integration\IntegrationTestCase;
use Pterodactyl\Exceptions\Service\Backup\BackupOperationConflictException;

class BackupIntegrityJobTest extends IntegrationTestCase
{
    public function testIntegrityJobSubmissionUsesDurableGenericDaemonContract(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $daemonJobId = (string) Str::uuid();
        $repository = m::mock(ElytraRepository::class);
        $repository->expects('setServer')
            ->once()
            ->with(m::on(fn (Server $candidate) => $candidate->is($server)))
            ->andReturnSelf();
        $repository->expects('createJob')
            ->once()
            ->with('backup_integrity', [
                'server_id' => $server->uuid,
                'mode' => 'full',
            ], m::on(fn (string $requestId) => Str::isUuid($requestId)))
            ->andReturn(['job_id' => $daemonJobId]);

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_integrity', [
            'operation' => 'integrity',
            'mode' => 'full',
        ], $user);

        $this->assertSame(ElytraJob::STATUS_SUBMITTED, $result['status']);
        $this->assertSame('integrity', $result['data']['operation']);
        $this->assertSame('full', $result['data']['mode']);
        $this->assertSame($daemonJobId, $result['elytra_job_id']);
        $this->assertDatabaseHas('elytra_jobs', [
            'uuid' => $result['job_id'],
            'server_id' => $server->id,
            'job_type' => 'backup_integrity',
            'status' => ElytraJob::STATUS_SUBMITTED,
        ]);
    }

    public function testIntegritySubmissionNeverClaimsAQueuedDifferentModeWillRun(): void
    {
        [$user, $server] = $this->generateTestAccount();
        ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_integrity',
            'job_data' => ['operation' => 'integrity', 'mode' => 'index'],
            'status' => ElytraJob::STATUS_RUNNING,
            'elytra_job_id' => (string) Str::uuid(),
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $this->expectException(BackupOperationConflictException::class);
        (new ElytraJobService($repository))->submitJob($server, 'backup_integrity', [
            'operation' => 'integrity',
            'mode' => 'full',
        ], $user);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('activeJobStatusProvider')]
    public function testIntegritySubmissionReusesAnyActiveCheckForTheServer(string $status): void
    {
        [$user, $server] = $this->generateTestAccount();
        $active = ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'job_type' => 'backup_integrity',
            'job_data' => ['operation' => 'integrity', 'mode' => 'subset-5'],
            'status' => $status,
            'elytra_job_id' => $status === ElytraJob::STATUS_PENDING ? null : (string) Str::uuid(),
            'next_retry_at' => $status === ElytraJob::STATUS_PENDING ? now()->addMinute() : null,
        ]);
        $repository = m::mock(ElytraRepository::class);
        $repository->shouldNotReceive('setServer');
        $repository->shouldNotReceive('createJob');

        $result = (new ElytraJobService($repository))->submitJob($server, 'backup_integrity', [
            'operation' => 'integrity',
            'mode' => 'subset-5',
        ], $user);

        $this->assertSame($active->uuid, $result['job_id']);
        $this->assertSame($status, $result['status']);
        $this->assertSame('subset-5', $result['data']['mode']);
        $this->assertSame(1, ElytraJob::query()
            ->where('server_id', $server->id)
            ->where('job_type', 'backup_integrity')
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

    public function testTerminalIntegrityCallbackPersistsValidatedResultAndServerHealth(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $job = $this->integrityJob($server, $user->id, 'subset-5');
        $checkedAt = CarbonImmutable::now()->startOfSecond();

        (new ElytraJobService(m::mock(ElytraRepository::class)))->updateJobStatus($job->elytra_job_id, [
            'request_id' => $job->uuid,
            'sequence' => 3,
            'job_type' => 'backup_integrity',
            'status' => ElytraJob::STATUS_COMPLETED,
            'successful' => true,
            'progress' => 100,
            'integrity_status' => 'error',
            'mode' => 'subset-5',
            'checked_at' => $checkedAt->toIso8601String(),
            'error' => 'missing pack file referenced by index',
            'repositories_checked' => 2,
        ], $server->node);

        $job->refresh();
        $server->refresh();
        $this->assertSame(ElytraJob::STATUS_COMPLETED, $job->status);
        $this->assertSame(Arr::sortRecursive([
            'integrity_status' => 'error',
            'mode' => 'subset-5',
            'checked_at' => $checkedAt->toIso8601String(),
            'error' => 'missing pack file referenced by index',
            'repositories_checked' => 2,
        ]), Arr::sortRecursive($job->result_data));
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame('subset-5', $server->backup_integrity_mode);
        $this->assertTrue($server->backup_integrity_checked_at->equalTo($checkedAt));
        $this->assertSame('missing pack file referenced by index', $server->backup_integrity_error);

        $formatted = app(BackupJob::class)->formatJobResponse($job);
        $this->assertSame($job->result_data, $formatted['result']);
    }

    public function testMismatchedIntegrityModeRollsBackTerminalCallback(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $job = $this->integrityJob($server, $user->id, 'index');

        try {
            (new ElytraJobService(m::mock(ElytraRepository::class)))->updateJobStatus($job->elytra_job_id, [
                'request_id' => $job->uuid,
                'sequence' => 1,
                'job_type' => 'backup_integrity',
                'status' => ElytraJob::STATUS_COMPLETED,
                'successful' => true,
                'integrity_status' => 'ok',
                'mode' => 'full',
                'checked_at' => CarbonImmutable::now()->toIso8601String(),
                'error' => null,
                'repositories_checked' => 1,
            ], $server->node);
            $this->fail('A callback for a different integrity mode was accepted.');
        } catch (\UnexpectedValueException) {
            $this->addToAssertionCount(1);
        }

        $this->assertSame(ElytraJob::STATUS_RUNNING, $job->fresh()->status);
        $this->assertNull($job->fresh()->result_data);
        $this->assertNull($server->fresh()->backup_integrity_status);
    }

    public function testGenericCompletionCannotHideAStrongerIntegrityFailure(): void
    {
        [$user, $server] = $this->generateTestAccount();
        $strongCheckedAt = CarbonImmutable::parse('2026-08-30T10:00:00Z');
        $server->forceFill([
            'backup_integrity_status' => 'error',
            'backup_integrity_mode' => 'full',
            'backup_integrity_checked_at' => $strongCheckedAt,
            'backup_integrity_error' => 'full check found corruption',
        ])->save();
        $weakFailure = $this->integrityJob($server, $user->id, 'index');

        $service = new ElytraJobService(m::mock(ElytraRepository::class));
        $service->updateJobStatus($weakFailure->elytra_job_id, [
            'request_id' => $weakFailure->uuid,
            'sequence' => 1,
            'job_type' => 'backup_integrity',
            'status' => ElytraJob::STATUS_COMPLETED,
            'successful' => true,
            'integrity_status' => 'error',
            'mode' => 'index',
            'checked_at' => '2026-08-30T11:00:00Z',
            'error' => 'index also failed',
            'repositories_checked' => 1,
        ], $server->node);

        $weakerSuccess = $this->integrityJob($server, $user->id, 'subset-5');
        $service->updateJobStatus($weakerSuccess->elytra_job_id, [
            'request_id' => $weakerSuccess->uuid,
            'sequence' => 1,
            'job_type' => 'backup_integrity',
            'status' => ElytraJob::STATUS_COMPLETED,
            'successful' => true,
            'integrity_status' => 'ok',
            'mode' => 'subset-5',
            'checked_at' => '2026-08-30T12:00:00Z',
            'error' => '',
            'repositories_checked' => 1,
        ], $server->node);

        $weakFailure->refresh();
        $weakerSuccess->refresh();
        $server->refresh();
        $this->assertSame('error', $weakFailure->result_data['integrity_status']);
        $this->assertSame('ok', $weakerSuccess->result_data['integrity_status']);
        $this->assertSame('error', $server->backup_integrity_status);
        $this->assertSame('full', $server->backup_integrity_mode);
        $this->assertTrue($server->backup_integrity_checked_at->equalTo($strongCheckedAt));
        $this->assertSame('full check found corruption', $server->backup_integrity_error);
    }

    public function testDownloadIsNotExposedAsAnUnimplementedGenericJob(): void
    {
        $handler = app(BackupJob::class);
        $this->assertContains('backup_integrity', $handler::getSupportedJobTypes());
        $this->assertNotContains('backup_download', $handler::getSupportedJobTypes());
        $this->assertSame([Permission::ACTION_BACKUP_READ], $handler->getRequiredPermissions('integrity'));

        $this->expectException(\Exception::class);
        (new ElytraJobService(m::mock(ElytraRepository::class)))->getJobHandler('backup_download');
    }

    private function integrityJob(Server $server, int $userId, string $mode): ElytraJob
    {
        return ElytraJob::create([
            'server_id' => $server->id,
            'user_id' => $userId,
            'job_type' => 'backup_integrity',
            'job_data' => ['operation' => 'integrity', 'mode' => $mode],
            'status' => ElytraJob::STATUS_RUNNING,
            'progress' => 80,
            'elytra_job_id' => (string) Str::uuid(),
        ]);
    }
}

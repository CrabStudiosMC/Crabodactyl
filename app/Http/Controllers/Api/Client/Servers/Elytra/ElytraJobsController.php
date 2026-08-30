<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra;

use Illuminate\Http\Request;
use Pterodactyl\Models\ApiKey;
use Pterodactyl\Models\Server;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Permission;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Illuminate\Auth\Access\AuthorizationException;
use Pterodactyl\Http\Controllers\Api\Client\ClientApiController;
use Pterodactyl\Services\Users\AccountIdentityConfirmationService;

class ElytraJobsController extends ClientApiController
{
    public function __construct(
        private ElytraJobService $elytraJobService,
        private AccountIdentityConfirmationService $identityConfirmationService,
    ) {
        parent::__construct();
    }

    public function index(Request $request, Server $server): JsonResponse
    {
        $jobType = $request->query('type');

        if (!$jobType) {
            if (!$request->user()->can(Permission::ACTION_BACKUP_READ, $server)) {
                throw new AuthorizationException();
            }
        } else {
            $handler = $this->elytraJobService->getJobHandler($jobType);
            $requiredPermissions = $handler->getRequiredPermissions('index');

            foreach ($requiredPermissions as $permission) {
                if (!$request->user()->can($permission, $server)) {
                    throw new AuthorizationException();
                }
            }
        }

        $jobs = $this->elytraJobService->listJobs(
            $server,
            $request->query('type'),
            $request->query('status'),
            $request->boolean('active')
        );

        return new JsonResponse([
            'object' => 'list',
            'data' => $jobs,
        ]);
    }

    public function create(Request $request, Server $server): JsonResponse
    {
        $jobType = $request->input('job_type');
        $jobData = $request->input('job_data', []);

        $handler = $this->elytraJobService->getJobHandler($jobType);

        // Authorize against the ACTUAL operation requested (job_data.operation), not a fixed
        // 'create'. Otherwise a subuser holding only backup.create could submit a
        // delete/delete_all/bulk_delete/restore/prune job and perform actions the panel gates
        // elsewhere behind backup.delete / backup.restore.
        $operation = is_array($jobData) ? ($jobData['operation'] ?? null) : null;
        $requiredPermissions = $handler->getRequiredPermissions((string) $operation);

        // Fail closed: an unknown or missing operation maps to no permission and is rejected.
        if (empty($requiredPermissions)) {
            throw new AuthorizationException();
        }

        foreach ($requiredPermissions as $permission) {
            if (!$request->user()->can($permission, $server)) {
                throw new AuthorizationException();
            }
        }

        // Restore overwrites live files and delete-all destroys the complete
        // backup repository. Match the dedicated endpoints so this generic
        // route cannot bypass their password and TOTP confirmation boundary.
        if (in_array($operation, ['restore', 'delete_all'], true)) {
            $this->requireDestructiveConfirmation($request);
        }

        $result = $this->elytraJobService->submitJob(
            $server,
            $jobType,
            $jobData,
            $request->user()
        );

        Activity::event('job:create')
            ->subject($server)
            ->property(['job_type' => $jobType, 'job_id' => $result['job_id']])
            ->log();

        return new JsonResponse($result);
    }

    public function show(Request $request, Server $server, string $jobId): JsonResponse
    {
        $job = $this->elytraJobService->getJobStatus($server, $jobId);

        if (!$job) {
            return response()->json(['error' => 'Job not found'], 404);
        }

        $handler = $this->elytraJobService->getJobHandler($job['type']);
        $requiredPermissions = $handler->getRequiredPermissions('show');

        foreach ($requiredPermissions as $permission) {
            if (!$request->user()->can($permission, $server)) {
                throw new AuthorizationException();
            }
        }

        return new JsonResponse([
            'object' => 'job',
            'attributes' => $job,
        ]);
    }

    public function cancel(Request $request, Server $server, string $jobId): JsonResponse
    {
        $job = $this->elytraJobService->getJobStatus($server, $jobId);

        if (!$job) {
            return response()->json(['error' => 'Job not found'], 404);
        }

        $handler = $this->elytraJobService->getJobHandler($job['type']);
        $requiredPermissions = $handler->getRequiredPermissions('cancel');

        foreach ($requiredPermissions as $permission) {
            if (!$request->user()->can($permission, $server)) {
                throw new AuthorizationException();
            }
        }

        $result = $this->elytraJobService->cancelJob($server, $jobId);

        Activity::event('job:cancel')
            ->subject($server)
            ->property(['job_id' => $jobId])
            ->log();

        return new JsonResponse($result);
    }

    /**
     * Require password (and TOTP, when enabled) re-confirmation for a destructive operation
     * issued from an interactive web session. API-key callers are exempt, matching the
     * dedicated backup restore and repository-delete endpoints.
     */
    private function requireDestructiveConfirmation(Request $request): void
    {
        // Cookie-authenticated Sanctum requests carry a TransientToken. Only
        // an actual scoped ApiKey is exempt from interactive confirmation.
        if ($request->user()->currentAccessToken() instanceof ApiKey) {
            return;
        }

        $this->identityConfirmationService->handle(
            $request->user(),
            $request->input('password'),
            $request->input('totp_code'),
        );
    }
}

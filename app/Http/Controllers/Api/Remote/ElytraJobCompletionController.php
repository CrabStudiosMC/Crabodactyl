<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Api\Remote;

use Illuminate\Http\JsonResponse;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Http\Requests\Api\Remote\ElytraJobCompleteRequest;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class ElytraJobCompletionController extends Controller
{
    public function __construct(
        private ElytraJobService $elytraJobService,
    ) {}

    public function update(ElytraJobCompleteRequest $request, string $jobId): JsonResponse
    {
        /** @var \Pterodactyl\Models\Node $node */
        $node = $request->attributes->get('node');

        try {
            $this->elytraJobService->updateJobStatus($jobId, $request->validated(), $node);

            return response()->json([
                'success' => true,
                'message' => 'Job status updated successfully',
            ]);
        } catch (HttpExceptionInterface $e) {
            // Authorization / HTTP errors (e.g. a node touching another node's job) must keep
            // their real status code instead of being masked as a generic 500.
            throw $e;
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 500);
        }
    }
}
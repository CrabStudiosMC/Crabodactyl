<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\ServerOperations;

use Exception;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Jobs\Server\ApplyEggChangeJob;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Permission;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

/**
 * Service for handling server egg configuration changes.
 *
 * Manages egg previews, validation, and asynchronous application of egg changes
 * including backup creation and file management.
 */
class EggChangeService
{
    public function __construct(
        private ServerOperationService $operationService,
        private ServerStateValidationService $validationService
    ) {}

    /**
     * Preview egg change information.
     */
    public function previewEggChange(Server $server, int $eggId, int $nestId): array
    {
        $this->validationService->validateServerState($server);
        
        $egg = Egg::query()
            ->with(['variables', 'nest'])
            ->findOrFail($eggId);
        
        if ($egg->nest_id !== $nestId) {
            throw new BadRequestHttpException('The specified egg does not belong to the specified nest.');
        }
        
        $variables = $egg->variables->where('user_viewable', true)->sortBy('name')->values();
        $dockerImages = $egg->docker_images ?? [];

        $result = [
            'egg' => [
                'id' => $egg->id,
                'name' => e($egg->name),
                'description' => e($egg->description),
                'startup' => $egg->startup,
            ],
            'variables' => $variables->map(function ($variable) {
                return [
                    'id' => $variable->id,
                    'name' => e($variable->name),
                    'description' => e($variable->description),
                    'env_variable' => $variable->env_variable,
                    'default_value' => $variable->default_value,
                    'user_viewable' => $variable->user_viewable,
                    'user_editable' => $variable->user_editable,
                    'rules' => $variable->rules,
                ];
            }),
            'docker_images' => $dockerImages,
            'default_docker_image' => !empty($dockerImages) ? array_keys($dockerImages)[0] : null,
        ];

        return $result;
    }

    /**
     * Authorise the software change and any explicit overrides using current permissions.
     *
     * @return array<int, string> Validated overrides keyed by variable ID.
     */
    public function validateOverrides(
        Server $server,
        User $user,
        Egg $egg,
        ?string $dockerImage,
        ?string $startupCommand,
        array $environment,
        bool $shouldBackup,
        bool $shouldWipe
    ): array {
        $allowedImages = array_values($egg->docker_images ?? []);
        $permissions = [Permission::ACTION_STARTUP_SOFTWARE];
        if ($dockerImage !== null && $dockerImage !== ($allowedImages[0] ?? null)) {
            $permissions[] = Permission::ACTION_STARTUP_DOCKER_IMAGE;
        }
        if ($startupCommand !== null && $startupCommand !== trim($egg->startup ?? '')) {
            $permissions[] = Permission::ACTION_STARTUP_COMMAND;
        }
        if ($environment !== []) {
            $permissions[] = Permission::ACTION_STARTUP_UPDATE;
        }
        if ($shouldBackup) {
            $permissions[] = Permission::ACTION_BACKUP_CREATE;
        }
        if ($shouldWipe) {
            $permissions[] = Permission::ACTION_FILE_DELETE;
        }
        if (!$user->can($permissions, $server)) {
            throw new AuthorizationException();
        }
        if ($dockerImage !== null && !in_array($dockerImage, $allowedImages, true)) {
            throw ValidationException::withMessages(['docker_image' => 'The selected Docker image is not allowed for this egg.']);
        }

        $variables = $egg->variables->keyBy('env_variable');
        $rules = [];
        $overrides = [];
        foreach ($environment as $name => $value) {
            $variable = $variables->get($name);
            if (!$variable || !$variable->user_viewable || !$variable->user_editable) {
                throw ValidationException::withMessages(["environment.$name" => 'This environment variable cannot be edited.']);
            }
            $rules["environment.$name"] = $variable->rules;
            $overrides[$variable->id] = $value ?? '';
        }

        Validator::make(['environment' => $environment], $rules)->validate();

        return $overrides;
    }

    /**
     * Apply egg change asynchronously.
     */
    public function applyEggChangeAsync(
        Server $server,
        User $user,
        int $eggId,
        int $nestId,
        ?string $dockerImage = null,
        ?string $startupCommand = null,
        array $environment = [],
        bool $shouldBackup = false,
        bool $shouldWipe = false
    ): array {
        $this->validationService->validateCanAcceptOperation($server, 'egg_change');
        $egg = Egg::query()->with('variables')->findOrFail($eggId);
        if ($egg->nest_id !== $nestId) {
            throw ValidationException::withMessages(['egg_id' => 'The selected egg does not belong to the specified nest.']);
        }

        $dockerImage = filled($dockerImage) ? trim($dockerImage) : null;
        $startupCommand = filled($startupCommand) ? trim($startupCommand) : null;
        $this->validateOverrides($server, $user, $egg, $dockerImage, $startupCommand, $environment, $shouldBackup, $shouldWipe);
        if ($dockerImage === (array_values($egg->docker_images ?? [])[0] ?? null)) {
            $dockerImage = null;
        }
        if ($startupCommand === trim($egg->startup ?? '')) {
            $startupCommand = null;
        }

        $operation = $this->operationService->createOperation(
            $server,
            $user,
            'egg_change',
            [
                'from_egg_id' => $server->egg_id,
                'to_egg_id' => $eggId,
                'from_nest_id' => $server->nest_id,
                'to_nest_id' => $nestId,
                'docker_image' => $dockerImage,
                'should_backup' => $shouldBackup,
                'should_wipe' => $shouldWipe,
            ]
        );
        
        try {
            ApplyEggChangeJob::dispatch(
                $server,
                $user,
                $eggId,
                $nestId,
                $dockerImage,
                $startupCommand,
                $environment,
                $shouldBackup,
                $shouldWipe,
                $operation->operation_id
            );
        } catch (Exception $e) {
            $operation->delete();
            
            Log::error('Failed to dispatch egg change job', [
                'server_id' => $server->id,
                'operation_id' => $operation->operation_id,
                'error' => $e->getMessage(),
            ]);
            
            throw new \RuntimeException('Failed to queue egg change operation. Please try again.');
        }
        
        return [
            'message' => 'Egg change operation has been queued for processing.',
            'operation_id' => $operation->operation_id,
            'status' => 'pending',
        ];
    }

}

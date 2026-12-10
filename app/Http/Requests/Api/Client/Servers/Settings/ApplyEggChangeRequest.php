<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Settings;

use Pterodactyl\Models\Permission;
use Pterodactyl\Http\Requests\Api\Client\ClientApiRequest;

/**
 * Request validation for applying egg configuration changes.
 *
 * Validates egg selection, Docker images, startup commands, and environment
 * variables with comprehensive cross-validation.
 */
class ApplyEggChangeRequest extends ClientApiRequest
{
    public function permission(): string
    {
        return Permission::ACTION_STARTUP_SOFTWARE;
    }

    public function rules(): array
    {
        return [
            'egg_id' => 'required|integer|exists:eggs,id',
            'nest_id' => 'required|integer|exists:nests,id',
            'docker_image' => 'sometimes|nullable|string|max:255',
            'startup_command' => 'sometimes|nullable|string|max:2048',
            'environment' => 'sometimes|array|max:50',
            'environment.*' => 'nullable|string|max:1024',
            'should_backup' => 'sometimes|boolean',
            'should_wipe' => 'sometimes|boolean',
        ];
    }
}

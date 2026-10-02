<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Files;

use Pterodactyl\Models\Permission;
use Pterodactyl\Contracts\Http\ClientPermissionsRequest;
use Pterodactyl\Http\Requests\Api\Client\ClientApiRequest;

class WriteFileContentRequest extends ClientApiRequest implements ClientPermissionsRequest
{
    /**
     * Returns the permissions string indicating which permission should be used to
     * validate that the authenticated user has permission to perform this action aganist
     * the given resource (server).
     */
    public function permission(): string
    {
        return $this->writeMode() === 'update' ? Permission::ACTION_FILE_UPDATE : Permission::ACTION_FILE_CREATE;
    }

    public function writeMode(): mixed
    {
        return $this->query('mode', 'upsert');
    }

    public function authorize(): bool
    {
        if (!in_array($this->writeMode(), ['create', 'update', 'upsert'], true) || !parent::authorize()) {
            return false;
        }

        return $this->writeMode() !== 'upsert'
            || $this->user()->can(Permission::ACTION_FILE_UPDATE, $this->route()->parameter('server'));
    }

    public function validationData(): array
    {
        return ['file' => $this->query('file'), 'mode' => $this->writeMode()];
    }

    /**
     * There is no rule here for the file contents since we just use the body content
     * on the request to set the file contents. If nothing is passed that is fine since
     * it just means we want to set the file to be empty.
     */
    public function rules(): array
    {
        return [
            'file' => 'required|string',
            'mode' => 'required|string|in:create,update,upsert',
        ];
    }
}

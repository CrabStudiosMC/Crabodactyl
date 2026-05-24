<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Files;

use Pterodactyl\Models\Permission;
use Pterodactyl\Contracts\Http\ClientPermissionsRequest;
use Pterodactyl\Http\Requests\Api\Client\ClientApiRequest;

class HashFilesRequest extends ClientApiRequest implements ClientPermissionsRequest
{
    /**
     * Check that the user making this request to the API is authorized to read
     * the files that exist for a given server.
     */
    public function permission(): string
    {
        return Permission::ACTION_FILE_READ;
    }

    public function rules(): array
    {
        return [
            'files' => 'required|array',
            'files.*' => 'string',
            'algorithm' => 'nullable|in:sha1',
        ];
    }
}

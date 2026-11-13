<?php

namespace Pterodactyl\Http\Requests\Api\Client;

class UpdateServerOrderRequest extends ClientApiRequest
{
    public function rules(): array
    {
        return [
            'order' => ['present', 'array', 'list', 'max:10000'],
            'order.*' => ['required', 'string', 'uuid', 'distinct'],
        ];
    }
}

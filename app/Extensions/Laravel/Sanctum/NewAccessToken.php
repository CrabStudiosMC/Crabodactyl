<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Extensions\Laravel\Sanctum;

use Pterodactyl\Models\ApiKey;
use Illuminate\Contracts\Support\Jsonable;
use Illuminate\Contracts\Support\Arrayable;

class NewAccessToken implements Arrayable, Jsonable
{
    /**
     * NewAccessToken constructor.
     */
    public function __construct(public ApiKey $accessToken, public string $plainTextToken)
    {
    }

    /**
     * Get the instance as an array.
     */
    public function toArray(): array
    {
        return [
            'accessToken' => $this->accessToken,
            'plainTextToken' => $this->plainTextToken,
        ];
    }

    /**
     * Convert the object to its JSON representation.
     */
    public function toJson($options = 0): string
    {
        return json_encode($this->toArray(), $options);
    }
}

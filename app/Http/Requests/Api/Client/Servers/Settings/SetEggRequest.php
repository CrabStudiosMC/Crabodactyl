<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Client\Servers\Settings;

use Pterodactyl\Models\Egg;
use Webmozart\Assert\Assert;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Permission;
use Pterodactyl\Contracts\Http\ClientPermissionsRequest;
use Pterodactyl\Http\Requests\Api\Client\ClientApiRequest;

class SetEggRequest extends ClientApiRequest implements ClientPermissionsRequest
{
    public function permission(): string
    {
        return Permission::ACTION_STARTUP_SOFTWARE;
    }

    public function rules(): array
    {
        /** @var \Pterodactyl\Models\Server $server */
        $server = $this->route()->parameter('server');

        Assert::isInstanceOf($server, Server::class);

        return [
            'egg_id' => ['required', 'integer', 'exists:eggs,id'],
            'nest_id' => ['required', 'integer', 'exists:nests,id'],
        ];
    }

    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            if ($this->filled(['egg_id', 'nest_id'])) {
                $egg = Egg::where('id', $this->input('egg_id'))
                    ->where('nest_id', $this->input('nest_id'))
                    ->first();

                if (!$egg) {
                    $validator->errors()->add('egg_id', 'The selected egg does not belong to the specified nest.');
                }
            }
        });
    }
}

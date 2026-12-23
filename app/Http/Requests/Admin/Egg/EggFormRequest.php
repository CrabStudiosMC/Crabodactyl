<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Admin\Egg;

use Pterodactyl\Http\Requests\Admin\AdminFormRequest;

class EggFormRequest extends AdminFormRequest
{
    public function rules(): array
    {
        $rules = [
            'name' => 'required|string|max:191',
            'description' => 'nullable|string',
            'docker_images' => ['required', 'string', 'regex:/^[\w#\.\/\- ]*\|?~?[\w\.\/\-:@ ]*$/im'],
            'force_outgoing_ip' => 'sometimes|boolean',
            'file_denylist' => 'array',
            'features' => 'sometimes|array',
            'startup' => 'required|string',
            'command_names' => ['required_with:extra_commands', 'array', 'list', 'max:64', 'size:' . (1 + count((array) $this->input('extra_commands')))],
            'command_names.*' => 'required|string|distinct:ignore_case|max:191',
            'extra_commands' => 'sometimes|array|list|max:63',
            'extra_commands.*' => 'required|string',
            'tags' => 'sometimes|array|list|max:64',
            'tags.*' => 'required|string|distinct:ignore_case|max:191',
            'icon_file' => 'nullable|file|mimetypes:image/png,image/jpeg,image/gif,image/webp|max:750',
            'remove_icon' => 'sometimes|boolean',
            'config_from' => 'sometimes|bail|nullable|numeric',
            'config_stop' => 'required_without:config_from|nullable|string|max:191',
            'config_startup' => 'required_without:config_from|nullable|json',
            'config_logs' => 'required_without:config_from|nullable|json',
            'config_files' => 'required_without:config_from|nullable|json',
        ];

        if ($this->method() === 'POST') {
            $rules['nest_id'] = 'required|numeric|exists:nests,id';
        }

        return $rules;
    }

    public function withValidator($validator)
    {
        $validator->sometimes('config_from', 'exists:eggs,id', function () {
            return (int) $this->input('config_from') !== 0;
        });
    }

    public function validated($key = null, $default = null): array
    {
        $data = parent::validated();

        if (isset($data['command_names'])) {
            $data['startup_commands'] = array_combine($data['command_names'], [$data['startup'], ...($data['extra_commands'] ?? [])]);
            $data['tags'] ??= [];
        } elseif ($this->route('egg')?->startup_commands) {
            $commands = $this->route('egg')->startup_commands;
            $commands[array_key_first($commands)] = $data['startup'];
            $data['startup_commands'] = $commands;
        }

        if ($icon = $data['icon_file'] ?? null) {
            $data['icon'] = 'data:' . $icon->getMimeType() . ';base64,' . base64_encode($icon->getContent());
        } elseif ($data['remove_icon'] ?? false) {
            $data['icon'] = null;
        }
        unset($data['command_names'], $data['extra_commands'], $data['icon_file'], $data['remove_icon']);

        return array_merge($data, [
            'force_outgoing_ip' => array_get($data, 'force_outgoing_ip', false),
            'features' => array_get($data, 'features', []),
        ]);
    }
}

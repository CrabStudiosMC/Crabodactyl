<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Eggs;

use Illuminate\Support\Arr;
use Pterodactyl\Models\Egg;
use Symfony\Component\Yaml\Yaml;
use Illuminate\Http\UploadedFile;
use Pterodactyl\Models\EggUpstream;
use Pterodactyl\Models\EggVariable;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Yaml\Exception\ParseException;

class EggParserService
{
    public const MAX_BYTES = 1048576;

    public function handle(UploadedFile $file): array
    {
        if ($file->getError() !== UPLOAD_ERR_OK || !$file->isFile()) {
            throw ValidationException::withMessages(['import_file' => 'Please upload a valid egg file.']);
        }

        return $this->parse($file->openFile()->fread(self::MAX_BYTES + 1));
    }

    public function parse(string $content): array
    {
        if (strlen($content) > self::MAX_BYTES) {
            throw ValidationException::withMessages(['import_file' => 'Egg files must not exceed 1 MiB.']);
        }

        $content = preg_replace('/^\xEF\xBB\xBF/', '', $content);
        try {
            if (str_starts_with(ltrim($content), '{')) {
                $egg = json_decode($content, true, 64, JSON_THROW_ON_ERROR);
            } else {
                $egg = Yaml::parse($content, Yaml::PARSE_EXCEPTION_ON_ALIAS | Yaml::PARSE_EXCEPTION_ON_INVALID_TYPE, 64);
                // Reject binary data and non-finite values before encoding model attributes.
                json_encode($egg, JSON_THROW_ON_ERROR, 64);
            }
        } catch (ParseException|\JsonException) {
            throw ValidationException::withMessages(['import_file' => 'The egg is not valid JSON or YAML.']);
        }

        $version = $egg['meta']['version'] ?? null;
        if (!in_array($version, ['PTDL_v2', 'PLCN_v3'], true)) {
            throw ValidationException::withMessages(['import_file' => 'Only Pterodactyl v2 (PTDL_v2) and Pelican v3 (PLCN_v3) eggs are supported.']);
        }

        validator($egg, [
            'variables' => 'present|array|list|max:512',
            'config' => 'required|array',
            'scripts.installation' => 'required|array',
            'scripts.installation.script' => 'nullable|string',
            'scripts.installation.entrypoint' => 'required|string|max:191',
            'scripts.installation.container' => 'required|string|max:191',
        ])->validate();

        $commands = $version === 'PTDL_v2' ? ['Default' => $egg['startup'] ?? null] : ($egg['startup_commands'] ?? []);
        if (!is_array($commands) || !$commands) {
            throw ValidationException::withMessages(['startup_commands' => 'Provide at least one startup command.']);
        }
        foreach ($commands as $name => $command) {
            if (trim((string) $name) === '' || mb_strlen((string) $name) > 191 || !is_string($command) || strlen($command) > 65535) {
                throw ValidationException::withMessages(['startup_commands' => 'Invalid startup command or label.']);
            }
        }

        $egg['startup_commands'] = $commands;
        $egg['startup'] = reset($commands);
        $egg['source_uuid'] = $egg['uuid'] ?? null;
        $egg['tags'] ??= null;
        $egg['icon'] = $egg['icon'] ?? $egg['image'] ?? null;
        $egg['features'] ??= null;
        $egg['file_denylist'] ??= [];
        $egg['config'] = $this->normaliseConfig($egg['config']);
        $egg['variables'] = $this->normaliseVariables($egg['variables']);

        $model = $this->fillFromParsed(new Egg(), $egg);
        $fields = $model->attributesToArray() + ['author' => $egg['author'] ?? null];
        $rules = Arr::except(Egg::$validationRules, ['uuid', 'nest_id']);
        $rules['author'] .= '|max:191';
        validator($fields, $rules + ['features.*' => 'string'])->validate();
        $this->validateTextLengths(Arr::except($fields, 'icon'));

        return $egg;
    }

    private function normaliseConfig(array $config): array
    {
        foreach (['files', 'startup', 'logs'] as $key) {
            $value = $config[$key] ?? ($key === 'files' ? [] : null);
            if (is_string($value)) {
                $value = json_decode($value, true, 64);
            }
            if (!is_array($value) || ($value && array_is_list($value))) {
                throw ValidationException::withMessages(["config.$key" => "Invalid egg $key configuration."]);
            }
            if ($key === 'files') {
                foreach ($value as $file) {
                    if (!is_string($file['parser'] ?? null) || !is_array($file['find'] ?? null)) {
                        throw ValidationException::withMessages(['config.files' => 'Every file needs a parser and replacement map.']);
                    }
                }
            }
            if ($key === 'startup') {
                validator($value, ['done' => 'present', 'done.*' => 'string'])->validate();
                if (!is_string($value['done']) && !is_array($value['done'])) {
                    throw ValidationException::withMessages(['config.startup' => 'Expected a startup message or list of messages.']);
                }
            }
            $config[$key] = json_encode((object) $value, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        }

        return $config;
    }

    private function normaliseVariables(array $variables): array
    {
        validator(['variables' => $variables], [
            'variables.*' => 'array',
            'variables.*.env_variable' => 'required|string|distinct:ignore_case',
        ], ['variables.*.env_variable.distinct' => 'The egg defines the same environment variable more than once.'])->validate();

        return array_map(function (array $item) {
            $variable = Arr::only($item, EggUpstream::VARIABLE_FIELDS);
            $variable['description'] = $variable['description'] ?? '';
            $value = $variable['default_value'] ?? '';
            if (is_scalar($value)) {
                $variable['default_value'] = is_bool($value) ? ($value ? 'true' : 'false') : (string) $value;
            }

            $rules = $variable['rules'] ?? [];
            if (is_array($rules)) {
                validator(['rules' => $rules], ['rules' => 'list', 'rules.*' => 'string'])->validate();
                $rules = implode('|', $rules);
            }
            $variable['rules'] = $rules === '' ? 'nullable' : $rules;
            validator($variable, EggVariable::$validationRules)->validate();
            $this->validateTextLengths($variable);
            if (in_array(strtoupper($variable['env_variable']), explode(',', EggVariable::RESERVED_ENV_NAMES), true)) {
                throw ValidationException::withMessages(['variables' => 'An environment variable uses a reserved name.']);
            }
            $variable['user_viewable'] = (bool) ($variable['user_viewable'] ?? false);
            $variable['user_editable'] = (bool) ($variable['user_editable'] ?? false);

            return $variable;
        }, $variables);
    }

    private function validateTextLengths(array $values): void
    {
        foreach ($values as $key => $value) {
            if (is_string($value) && strlen($value) > 65535) {
                throw ValidationException::withMessages([$key => 'The value exceeds the database text limit.']);
            }
        }
    }

    public function fillFromParsed(Egg $model, array $parsed): Egg
    {
        return $model->forceFill([
            'name' => $parsed['name'] ?? null,
            'description' => $parsed['description'] ?? null,
            'features' => $parsed['features'],
            'docker_images' => $parsed['docker_images'] ?? null,
            'file_denylist' => $parsed['file_denylist'],
            'source_uuid' => $parsed['source_uuid'],
            'tags' => $parsed['tags'],
            'icon' => $parsed['icon'],
            'update_url' => $parsed['meta']['update_url'] ?? null,
            'config_files' => $parsed['config']['files'],
            'config_startup' => $parsed['config']['startup'],
            'config_logs' => $parsed['config']['logs'],
            'config_stop' => $parsed['config']['stop'] ?? null,
            'startup' => $parsed['startup'],
            'startup_commands' => $parsed['startup_commands'],
            'script_install' => $parsed['scripts']['installation']['script'] ?? null,
            'script_entry' => $parsed['scripts']['installation']['entrypoint'],
            'script_container' => $parsed['scripts']['installation']['container'],
        ]);
    }
}

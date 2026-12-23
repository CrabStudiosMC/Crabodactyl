<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Eggs\Sharing;

use Carbon\Carbon;
use Pterodactyl\Models\Egg;
use Symfony\Component\Yaml\Yaml;
use Pterodactyl\Models\EggVariable;
use Pterodactyl\Contracts\Repository\EggRepositoryInterface;

class EggExporterService
{
    /**
     * EggExporterService constructor.
     */
    public function __construct(protected EggRepositoryInterface $repository)
    {
    }

    /**
     * Return a Pelican v3 representation of an egg and its variables.
     *
     * @throws \Pterodactyl\Exceptions\Repository\RecordNotFoundException
     */
    public function handle(int $egg, string $format = 'json'): string
    {
        $egg = $this->repository->getWithExportAttributes($egg);

        $struct = [
            '_comment' => 'DO NOT EDIT: FILE GENERATED AUTOMATICALLY BY CRABODACTYL - https://github.com/CrabStudiosMC/Crabodactyl',
            'meta' => [
                'version' => Egg::EXPORT_VERSION,
                'update_url' => $egg->update_url,
            ],
            'exported_at' => Carbon::now()->toAtomString(),
            'name' => $egg->name,
            'author' => $egg->author,
            'uuid' => $egg->source_uuid ?? $egg->uuid,
            'description' => $egg->description,
            'tags' => $egg->tags ?? [],
            'icon' => $egg->icon,
            'features' => $egg->inherit_features ?? [],
            'docker_images' => $egg->docker_images,
            'file_denylist' => array_values(array_filter($egg->inherit_file_denylist ?? [])),
            'startup_commands' => $egg->startupCommandOptions(),
            'config' => [
                'files' => $egg->inherit_config_files,
                'startup' => $egg->inherit_config_startup,
                'logs' => $egg->inherit_config_logs,
                'stop' => $egg->inherit_config_stop,
            ],
            'scripts' => [
                'installation' => [
                    'script' => $egg->copy_script_install,
                    'container' => $egg->copy_script_container,
                    'entrypoint' => $egg->copy_script_entry,
                ],
            ],
            'variables' => $egg->variables->values()->map(function (EggVariable $variable, int $index) {
                return [
                    'sort' => $index + 1,
                    'name' => $variable->name,
                    'description' => $variable->description,
                    'env_variable' => $variable->env_variable,
                    'default_value' => $variable->default_value,
                    'user_viewable' => $variable->user_viewable,
                    'user_editable' => $variable->user_editable,
                    'rules' => explode('|', $variable->rules),
                ];
            })->all(),
        ];

        if ($format === 'yaml') {
            foreach (['files', 'startup', 'logs'] as $key) {
                $struct['config'][$key] = json_decode($struct['config'][$key] ?? '{}', false, 512, JSON_THROW_ON_ERROR);
            }

            return Yaml::dump($struct, 10, 2, Yaml::DUMP_MULTI_LINE_LITERAL_BLOCK | Yaml::DUMP_OBJECT_AS_MAP);
        }

        return json_encode($struct, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }
}

<?php

namespace Pterodactyl\Models;

/**
 * @property int $egg_id
 * @property string $source
 * @property \Carbon\Carbon $checked_at
 * @property string|null $error
 * @property int|null $differences
 * @property array|null $candidate
 * @property array|null $previous
 * @property \Carbon\Carbon|null $saved_at
 */
class EggUpstream extends Model
{
    // Identity, inheritance, privileges and the source URL always stay local.
    public const FIELDS = [
        'name', 'description', 'icon', 'tags', 'features', 'docker_images', 'file_denylist', 'startup_commands',
        'config_files', 'config_startup', 'config_logs', 'config_stop',
        'script_install', 'script_entry', 'script_container',
    ];

    public const VARIABLE_FIELDS = [
        'env_variable', 'name', 'description', 'default_value', 'rules', 'user_viewable', 'user_editable',
    ];

    protected $primaryKey = 'egg_id';
    public $incrementing = false;
    public $timestamps = false;

    protected $casts = [
        'checked_at' => 'datetime',
        'saved_at' => 'datetime',
        'candidate' => 'array',
        'previous' => 'array',
    ];

    public static function definition(Egg $egg): array
    {
        $fields = $egg->only(self::FIELDS);
        $fields['startup_commands'] = self::encodeCommands($egg->startupCommandOptions());

        return $fields;
    }

    public static function encodeCommands(array $commands): string
    {
        // The first command is the default. JSON columns can reorder nested object keys.
        return json_encode($commands, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}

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
        'name', 'description', 'features', 'docker_images', 'file_denylist', 'startup',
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
}

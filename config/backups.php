<?php

// Modified by Crabodactyl.
use Pterodactyl\Models\Backup;

return [
    // The backup driver to use for this Panel instance. All client-generated server backups
    // will be stored here by default. Changing this selects a different repository for new
    // backups; it does not migrate existing snapshots. Keep the old adapter configured until
    // every old snapshot and its pending maintenance work has been retired deliberately.
    // Options: rustic_local, rustic_s3
    'default' => env('APP_BACKUP_DRIVER', Backup::ADAPTER_RUSTIC_LOCAL),

    // This value is used to determine the lifespan of UploadPart presigned urls for S3 storage.
    // Value is in minutes, so this would default to an hour.
    'presigned_url_lifespan' => env('BACKUP_PRESIGNED_URL_LIFESPAN', 60),

    // This value defines the maximal size of a single part for the S3 multipart upload during backups
    // The maximal part size must be given in bytes. The default value is 5GB.
    // Note that 5GB is the maximum for a single part when using AWS S3.
    'max_part_size' => env('BACKUP_MAX_PART_SIZE', 5 * 1024 * 1024 * 1024),

    // The time to wait before automatically failing a backup, time is in minutes and defaults
    // to 6 hours.  To disable this feature, set the value to `0`.
    'prune_age' => env('BACKUP_PRUNE_AGE', 360),

    // Fallback limit for the number of unlocked automatic backups to keep per server. This is
    // only used for servers that do NOT have an explicit per-server backup limit configured;
    // when a server has its own backup limit set, that limit takes precedence and governs the
    // total backup count instead. When the limit is exceeded, the oldest unlocked automatic
    // backups will be automatically deleted. Locked backups do not count toward this limit and
    // are preserved indefinitely. Set to 0 to disable automatic pruning. Defaults to 32.
    'automatic_backup_limit' => env('BACKUP_AUTOMATIC_LIMIT', 32),

    'disks' => [
        // Configuration for Rustic local backups. Rustic provides deduplicated,
        // encrypted backups with fast incremental snapshots.
        'rustic_local' => [
            'adapter' => Backup::ADAPTER_RUSTIC_LOCAL,

            // Path to rustic binary
            'binary_path' => env('RUSTIC_BINARY_PATH', 'rustic'),

            // Base path where rustic repositories will be stored (one per server). Treat this
            // value as persistent repository identity: changing it does not move old data.
            'repository_base_path' => env('RUSTIC_REPOSITORY_BASE_PATH', '/var/lib/pterodactyl/rustic-repos'),

            // Repository version (optional, default handled by rustic)
            'repository_version' => env('RUSTIC_REPOSITORY_VERSION', 2),

            // Pack size configuration for performance tuning
            'tree_pack_size_mb' => env('RUSTIC_TREE_PACK_SIZE_MB', 4),
            'data_pack_size_mb' => env('RUSTIC_DATA_PACK_SIZE_MB', 32),

            // Maximum lifetime of a Rustic prune process in seconds. Large
            // remote repositories can legitimately take hours to compact.
            'prune_timeout' => env('RUSTIC_PRUNE_TIMEOUT', 6 * 60 * 60),

            // Separate native S3 cleanup and authoritative repository-purge
            // ceilings used when generating a new Elytra node configuration.
            'prune_cleanup_timeout' => env('RUSTIC_PRUNE_CLEANUP_TIMEOUT', 60 * 60),
            'delete_all_timeout' => env('RUSTIC_DELETE_ALL_TIMEOUT', 24 * 60 * 60),
            'integrity_check_timeout' => env('RUSTIC_INTEGRITY_CHECK_TIMEOUT', 24 * 60 * 60),

            // Hot/cold storage setup option
            'use_cold_storage' => env('RUSTIC_LOCAL_USE_COLD_STORAGE', false),
            'hot_repository_path' => env('RUSTIC_LOCAL_HOT_REPOSITORY_PATH', ''),
        ],

        // Configuration for Rustic S3 backups. Combines Rustic's features with S3 storage.
        'rustic_s3' => [
            'adapter' => Backup::ADAPTER_RUSTIC_S3,

            // S3 configuration
            'endpoint' => env('RUSTIC_S3_ENDPOINT', env('AWS_ENDPOINT')),
            // Optional object download proxy; writes and repository listing use the S3 endpoint.
            'read_endpoint' => env('RUSTIC_S3_READ_ENDPOINT', ''),
            'region' => env('RUSTIC_S3_REGION', env('AWS_DEFAULT_REGION', 'us-east-1')),
            'bucket' => env('RUSTIC_S3_BUCKET'),
            // Treat bucket + prefix + server UUID as persistent repository identity. Changing
            // the bucket or prefix does not migrate an existing repository.
            'prefix' => env('RUSTIC_S3_PREFIX', 'rustic-repos/'),

            // S3 credentials
            'key' => env('RUSTIC_S3_ACCESS_KEY_ID', env('AWS_ACCESS_KEY_ID')),
            'secret' => env('RUSTIC_S3_SECRET_ACCESS_KEY', env('AWS_SECRET_ACCESS_KEY')),
            'session_token' => env('RUSTIC_S3_SESSION_TOKEN', env('AWS_SESSION_TOKEN', '')),

            // Hot/cold storage configuration
            'use_cold_storage' => env('RUSTIC_S3_USE_COLD_STORAGE', false),
            'hot_bucket' => env('RUSTIC_S3_HOT_BUCKET', ''),
            'cold_storage_class' => env('RUSTIC_S3_COLD_STORAGE_CLASS', 'GLACIER'),

            // Connection options
            'force_path_style' => env('RUSTIC_S3_FORCE_PATH_STYLE', false),
            'disable_ssl' => env('RUSTIC_S3_DISABLE_SSL', false),
            'ca_cert_path' => env('RUSTIC_S3_CA_CERT_PATH', ''),
        ],
    ],
];

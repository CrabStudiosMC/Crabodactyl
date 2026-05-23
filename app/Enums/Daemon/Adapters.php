<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Enums\Daemon;

use Illuminate\Support\Facades\Log;

enum Adapters: string
{

    case ADAPTER_RUSTIC_LOCAL = 'rustic_local';
    case ADAPTER_RUSTIC_S3 = 'rustic_s3';

    private const ELYTRA = [
        self::ADAPTER_RUSTIC_LOCAL,
        self::ADAPTER_RUSTIC_S3,
    ];

    public static function all(): array
    {
        return array_column(self::cases(), 'value', 'value');
    }

    public static function all_elytra(): array
    {
        return array_column(self::ELYTRA, "value");
    }

    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}

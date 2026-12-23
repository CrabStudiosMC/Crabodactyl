<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Eggs\Sharing;

use Pterodactyl\Models\Egg;
use Illuminate\Http\UploadedFile;
use Pterodactyl\Models\ServerVariable;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Services\Eggs\EggParserService;

class EggUpdateImporterService
{
    public function __construct(protected ConnectionInterface $connection, protected EggParserService $parser)
    {
    }

    public function handle(Egg $egg, UploadedFile $file): Egg
    {
        $parsed = $this->parser->handle($file);

        return $this->connection->transaction(function () use ($egg, $parsed) {
            $egg = Egg::query()->lockForUpdate()->findOrFail($egg->id);
            $removed = $egg->variables()
                ->whereNotIn('env_variable', array_column($parsed['variables'], 'env_variable'))
                ->lockForUpdate()->pluck('id');
            if ($removed->isNotEmpty()) {
                if (ServerVariable::query()->whereIn('variable_id', $removed)->exists()) {
                    throw ValidationException::withMessages(['import_file' => 'Cannot remove variables that have saved server values.']);
                }

                $egg->variables()->whereIn('id', $removed)->delete();
            }

            $parsed['meta']['update_url'] = $egg->update_url ?? $parsed['meta']['update_url'] ?? null;
            $parsed['source_uuid'] ??= $egg->source_uuid;
            $parsed['icon'] ??= $egg->icon;
            $parsed['tags'] ??= $egg->tags;
            $this->parser->fillFromParsed($egg, $parsed)->save();
            foreach ($parsed['variables'] as $variable) {
                $egg->variables()->updateOrCreate(['env_variable' => $variable['env_variable']], $variable);
            }

            return $egg->refresh();
        });
    }
}

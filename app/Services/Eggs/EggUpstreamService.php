<?php

namespace Pterodactyl\Services\Eggs;

use Illuminate\Support\Arr;
use Pterodactyl\Models\Egg;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Models\EggUpstream;
use Illuminate\Http\Client\RequestException;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Client\ConnectionException;
use Pterodactyl\Services\Eggs\Variables\VariableUpdateService;
use Pterodactyl\Services\Eggs\Variables\VariableCreationService;

class EggUpstreamService
{
    public function __construct(
        private EggUpstreamSource $source,
        private VariableCreationService $createVariable,
        private VariableUpdateService $updateVariable,
    ) {
    }

    public function check(Egg $egg): ?EggUpstream
    {
        $candidate = $error = null;
        try {
            $candidate = $this->source->fetch($egg->update_url);
        } catch (ConnectionException|RequestException) {
            $error = 'Could not reach the upstream source. Check the URL and try again.';
        } catch (\LengthException) {
            $error = 'The upstream egg exceeds 1 MiB.';
        } catch (ValidationException $e) {
            $error = $e->errors()['update_url'][0] ?? $e->errors()['import_file'][0]
                ?? 'The upstream egg failed validation. Check its format and variables.';
        } catch (\JsonException|\TypeError|\ErrorException) {
            $error = 'The source did not return a valid Pterodactyl v2 or Pelican v3 egg.';
        }

        // Do not hold a database lock during the HTTP request.
        return DB::transaction(function () use ($egg, $candidate, $error) {
            $current = Egg::query()->lockForUpdate()->find($egg->id);
            if (!$current || $current->update_url !== $egg->update_url) {
                return null;
            }

            $state = $current->upstream()->firstOrNew();
            $state->source = $current->update_url;
            $state->checked_at = now();
            $state->error = $error;
            $state->candidate = $candidate;
            $state->differences = $candidate ? count($this->changes($this->snapshot($current), $candidate)) : null;
            $state->save();

            return $state;
        });
    }

    private function snapshot(Egg $egg): array
    {
        $variables = [];
        foreach ($egg->variables as $variable) {
            $variables[$variable->env_variable] = $variable->only(EggUpstream::VARIABLE_FIELDS);
        }

        return EggUpstream::definition($egg) + ['variables' => $variables];
    }

    private function changes(array $local, array $target): array
    {
        // Snapshots saved before multiple commands only contain the default startup.
        if (isset($target['startup'])) {
            $target['startup_commands'] = EggUpstream::encodeCommands(['Default' => $target['startup']]);
        }

        $changes = [];
        foreach (EggUpstream::FIELDS as $field) {
            if (!array_key_exists($field, $target) || $local[$field] === $target[$field]) {
                continue;
            }

            // Ignore formatting differences in embedded JSON without changing the stored text.
            if (in_array($field, ['config_files', 'config_logs', 'config_startup'], true)
                && $local[$field] !== null && $target[$field] !== null
                && json_encode(json_decode($local[$field])) === json_encode(json_decode($target[$field]))) {
                continue;
            }
            $changes[$field] = $target[$field];
        }

        // Match by environment name, independent of export order and database IDs.
        foreach (array_keys($local['variables'] + $target['variables']) as $name) {
            $before = $local['variables'][$name] ?? null;
            $after = $target['variables'][$name] ?? null;
            if (!$before || !$after) {
                $changes["variables.$name"] = $after;
                continue;
            }

            foreach (EggUpstream::VARIABLE_FIELDS as $field) {
                if ($before[$field] !== $after[$field]) {
                    $changes["variables.$name.$field"] = $after[$field];
                }
            }
        }

        return $changes;
    }

    public function review(Egg $egg, bool $previous): array
    {
        $state = $egg->upstream;
        $local = $this->snapshot($egg);
        $target = $previous ? $state?->previous : ($state?->source === $egg->update_url ? $state?->candidate : null);

        return [
            'local' => $local,
            'changes' => $target ? $this->changes($local, $target) : [],
            'revision' => hash('sha256', serialize([$egg->id, $egg->update_url, $previous, $local, $target])),
        ];
    }

    public function apply(Egg $egg, bool $previous, string $revision, array $selected): void
    {
        DB::transaction(function () use ($egg, $previous, $revision, $selected) {
            $egg = Egg::query()->lockForUpdate()->findOrFail($egg->id);
            $egg->setRelation('variables', $egg->variables()->lockForUpdate()->get());
            $review = $this->review($egg, $previous);
            $changes = $review['changes'];
            if (!hash_equals($review['revision'], $revision) || !$selected || array_diff($selected, array_keys($changes))) {
                throw ValidationException::withMessages(['changes' => 'The selection is invalid or the definition changed. Review the latest differences and try again.']);
            }

            $next = $review['local'];
            foreach ($selected as $key) {
                if (str_starts_with($key, 'variables.') && $changes[$key] === null) {
                    Arr::forget($next, $key);
                } else {
                    Arr::set($next, $key, $changes[$key]);
                }
            }

            $names = array_map('strtoupper', array_keys($next['variables']));
            if (count($names) !== count(array_unique($names))) {
                throw ValidationException::withMessages(['changes' => 'The selection would create duplicate environment variables.']);
            }

            $variables = $egg->variables->keyBy('env_variable');
            foreach ($variables as $name => $variable) {
                if (!isset($next['variables'][$name])) {
                    if ($variable->serverVariable()->exists()) {
                        throw ValidationException::withMessages(['changes' => "Cannot remove $name while servers have saved values."]);
                    }
                    $variable->delete();
                }
            }

            foreach ($next['variables'] as $name => $attributes) {
                if ($attributes === ($review['local']['variables'][$name] ?? null)) {
                    continue;
                }

                $attributes['options'] = array_keys(array_filter(Arr::only($attributes, ['user_viewable', 'user_editable'])));
                if ($variables->has($name)) {
                    $this->updateVariable->handle($variables->get($name), $attributes);
                } else {
                    $this->createVariable->handle($egg->id, $attributes);
                }
            }

            $fields = Arr::only($next, array_intersect($selected, EggUpstream::FIELDS));
            if (isset($fields['startup_commands'])) {
                $fields['startup_commands'] = json_decode($fields['startup_commands'], true, flags: JSON_THROW_ON_ERROR);
                $fields['startup'] = reset($fields['startup_commands']);
            }

            $egg->fill($fields)->save();
            $state = $egg->upstream;
            $state->previous = $review['local'];
            $state->saved_at = now();
            if ($state->candidate) {
                $state->differences = count($this->changes($next, $state->candidate));
            }
            $state->save();
        });
    }
}

<?php

namespace Pterodactyl\Http\Controllers\Admin\Nests;

use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Nest;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Client\HttpClientException;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Eggs\EggCatalogue;
use Pterodactyl\Services\Eggs\EggParserService;
use Pterodactyl\Services\Eggs\EggUpstreamSource;
use Pterodactyl\Services\Nests\NestCreationService;
use Pterodactyl\Services\Eggs\Sharing\EggImporterService;

class EggImportController extends Controller
{
    public function catalogue(EggCatalogue $catalogue): JsonResponse
    {
        $installed = Egg::query()->with('nest:id,name')->whereNotNull('update_url')
            ->get(['id', 'name', 'nest_id', 'update_url'])->keyBy('update_url');

        $entries = array_map(function (array $entry) use ($installed) {
            $egg = $installed->get($entry['url']);
            unset($entry['url']);

            return $entry + ['installed' => $egg ? $this->summary($egg) : null];
        }, $catalogue->entries());

        return response()->json(['entries' => $entries])->header('Cache-Control', 'private, no-store');
    }

    public function preview(Request $request, EggCatalogue $catalogue, EggParserService $parser, EggUpstreamSource $source): JsonResponse
    {
        $input = $request->validate([
            'source' => 'required|in:catalogue,url,file,custom',
            'catalogue_id' => 'exclude_unless:source,catalogue|required|string|size:64',
            'import_file_url' => 'exclude_unless:source,url|required|string|max:2048',
            'import_file' => 'exclude_unless:source,file|required|file|max:1024',
        ]);

        $url = $input['source'] === 'catalogue' ? $catalogue->find($input['catalogue_id'])['url'] : ($input['import_file_url'] ?? null);
        try {
            $parsed = match ($input['source']) {
                'file' => $parser->handle($input['import_file']),
                'custom' => $parser->parse($this->customEgg($request)),
                default => $parser->parse($source->download($url)),
            };
        } catch (HttpClientException) {
            throw ValidationException::withMessages(['source' => 'Could not download this egg. Check the source and try again.']);
        } catch (\LengthException) {
            throw ValidationException::withMessages(['source' => 'The egg exceeds 1 MiB.']);
        }

        if ($url !== null) {
            // Follow the source the administrator chose, even when the file advertises a different URL.
            $parsed['meta']['update_url'] = $url;
        }

        $existing = $this->existing($parsed);
        $token = Str::random(40);
        if (!$existing) {
            // Install exactly the definition reviewed, even if the remote file changes meanwhile.
            Cache::put($this->previewKey($request, $token), $parsed, now()->addMinutes(10));
        }

        return response()->json([
            'token' => $token,
            'installed' => $existing ? $this->summary($existing) : null,
            'preview' => Arr::only($parsed, ['name', 'description', 'author', 'tags', 'icon', 'docker_images', 'startup_commands']) + [
                'version' => $parsed['meta']['version'],
                'variables' => array_map(fn ($variable) => Arr::only($variable, ['name', 'env_variable', 'default_value']), $parsed['variables']),
                'script_install' => $parsed['scripts']['installation']['script'] ?? null,
                'script_container' => $parsed['scripts']['installation']['container'] ?? null,
            ],
        ])->header('Cache-Control', 'private, no-store');
    }

    public function install(Request $request, NestCreationService $nests, EggImporterService $importer): JsonResponse
    {
        $input = $request->validate([
            'token' => 'required|string|size:40|alpha_num:ascii',
            'nest_id' => 'nullable|required_without:nest_name|integer|exists:nests,id',
            'nest_name' => 'nullable|required_without:nest_id|prohibits:nest_id|string|max:191',
        ]);

        $key = $this->previewKey($request, $input['token']);
        $egg = Cache::lock('eggs:import', 30)->get(function () use ($key, $input, $nests, $importer) {
            $parsed = Cache::get($key);
            if (!$parsed) {
                throw ValidationException::withMessages(['token' => 'This preview has expired. Preview the egg again.']);
            }

            $egg = DB::transaction(function () use ($input, $parsed, $nests, $importer) {
                if ($existing = $this->existing($parsed)) {
                    return $existing;
                }

                $nest = isset($input['nest_id'])
                    ? Nest::findOrFail($input['nest_id'])
                    : Nest::where('name', $input['nest_name'])->first() ?? $nests->handle(['name' => $input['nest_name']]);

                if ($nest->eggs()->where('name', $parsed['name'])->exists()) {
                    throw ValidationException::withMessages(['nest_id' => 'This nest already contains an egg with that name. Choose a different nest or update the existing egg.']);
                }

                return $importer->importParsed($parsed, $nest->id);
            });
            Cache::forget($key);

            return $egg;
        });
        if (!$egg) {
            throw ValidationException::withMessages(['token' => 'Another egg is being imported. Try again in a moment.']);
        }

        return response()->json($this->summary($egg) + ['redirect' => route('admin.nests.egg.view', $egg->id)]);
    }

    private function previewKey(Request $request, string $token): string
    {
        return 'eggs:preview:' . $request->user()->id . ':' . $token;
    }

    private function summary(Egg $egg): array
    {
        return ['egg' => $egg->only(['id', 'name']), 'nest' => $egg->nest->only(['id', 'name'])];
    }

    private function existing(array $parsed): ?Egg
    {
        if ($url = $parsed['meta']['update_url'] ?? null) {
            return Egg::where('update_url', $url)->first();
        }

        // Some upstream definitions share a UUID, so also match the name.
        if ($uuid = $parsed['source_uuid'] ?? null) {
            return Egg::where('uuid', $uuid)->orWhere(['source_uuid' => $uuid, 'name' => $parsed['name']])->first();
        }

        return null;
    }

    private function customEgg(Request $request): string
    {
        $input = $request->validate([
            'name' => 'required|string|max:191',
            'description' => 'nullable|string|max:10000',
            'docker_image' => 'required|string|max:191',
            'startup' => 'required|string|max:8192',
            'script_install' => 'nullable|string|max:65535',
        ]);

        return json_encode([
            'meta' => ['version' => Egg::EXPORT_VERSION],
            'name' => $input['name'],
            'author' => config('pterodactyl.service.author'),
            'description' => $input['description'] ?? '',
            'docker_images' => ['Default' => $input['docker_image']],
            'startup_commands' => ['Default' => $input['startup']],
            'config' => ['files' => [], 'startup' => ['done' => ''], 'logs' => [], 'stop' => '^C'],
            'scripts' => ['installation' => [
                'script' => $input['script_install'] ?? null,
                'container' => 'alpine:3.22',
                'entrypoint' => 'ash',
            ]],
            'variables' => [],
        ], JSON_THROW_ON_ERROR);
    }
}

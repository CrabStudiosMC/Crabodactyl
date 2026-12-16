<?php

namespace Pterodactyl\Services\Eggs;

use GuzzleHttp\Psr7\Utils;
use Illuminate\Support\Arr;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\EggUpstream;
use Pterodactyl\Models\EggVariable;
use Illuminate\Support\Facades\Http;
use Illuminate\Http\Client\RequestException;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Client\ConnectionException;

class EggUpstreamSource
{
    private const MAX_BYTES = 1048576;

    public function __construct(private EggParserService $parser)
    {
    }

    public function validateUrl(string $url): void
    {
        $parts = parse_url($url);
        if (!filter_var($url, FILTER_VALIDATE_URL) || !in_array($parts['scheme'] ?? '', ['http', 'https'], true)
            || isset($parts['user']) || isset($parts['fragment'])
            || !in_array(strtolower($parts['host'] ?? ''), config('pterodactyl.allowed_egg_hosts'), true)) {
            throw ValidationException::withMessages(['update_url' => 'Use a direct HTTP or HTTPS URL on a host listed in ALLOWED_EGG_HOSTS.']);
        }
    }

    public function fetch(string $url): array
    {
        $this->validateUrl($url);

        $tooLarge = false;
        try {
            $response = Http::withoutRedirecting()->connectTimeout(3)->timeout(10)->withOptions([
                'decode_content' => false,
                'progress' => static function ($total, $downloaded) use (&$tooLarge): void {
                    // The stream handler ignores callback return values.
                    if (max($total, $downloaded) > self::MAX_BYTES) {
                        $tooLarge = true;
                        throw new \LengthException();
                    }
                },
            ])->get($url);
        } catch (ConnectionException|RequestException $e) {
            if ($tooLarge) {
                throw new \LengthException();
            }

            throw $e;
        }

        $body = Utils::copyToString($response->toPsrResponse()->getBody(), self::MAX_BYTES + 1);
        if (strlen($body) > self::MAX_BYTES) {
            throw new \LengthException();
        }
        if (!$response->ok()) {
            throw ValidationException::withMessages(['update_url' => "The source returned HTTP {$response->status()}. Check the direct URL."]);
        }

        return $this->parse($body);
    }

    private function parse(string $body): array
    {
        $data = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($data)) {
            throw new \JsonException();
        }

        validator($data, [
            'meta.version' => 'required|in:PTDL_v1,PTDL_v2',
            'variables' => 'present|array|list|max:512',
            'file_denylist' => 'nullable|array',
            'images' => 'sometimes|array',
            'docker_images' => 'sometimes|array',
            'config' => 'required|array',
        ])->validate();
        validator($data, [
            'variables.*' => 'array',
            'variables.*.env_variable' => 'required|string|distinct:ignore_case',
        ])->validate();

        $parsed = $this->parser->convertToV2($data);
        $egg = $this->parser->fillFromParsed(new Egg(), $parsed);
        $fields = $egg->only(EggUpstream::FIELDS);
        validator($fields, Arr::except(Egg::$validationRules, ['uuid', 'nest_id', 'author']) + [
            'features.*' => 'string',
            'script_install' => 'nullable|string',
            'script_entry' => 'required|string|max:191',
            'script_container' => 'required|string|max:191',
        ])->validate();

        if (!is_object(json_decode($fields['config_files'])) || !is_array(json_decode($fields['config_startup'], true))) {
            throw ValidationException::withMessages(['config' => 'Invalid egg configuration.']);
        }

        $this->validateTextLengths($fields);
        $variables = [];
        foreach ($parsed['variables'] as $item) {
            $variable = Arr::only($item, EggUpstream::VARIABLE_FIELDS);
            validator($variable, EggVariable::$validationRules)->validate();
            $this->validateTextLengths($variable);
            if (in_array(strtoupper($variable['env_variable']), explode(',', EggVariable::RESERVED_ENV_NAMES), true)) {
                throw ValidationException::withMessages(['variables' => 'Reserved environment variable.']);
            }
            $variable += ['description' => '', 'default_value' => ''];
            $variable['user_viewable'] = (bool) ($variable['user_viewable'] ?? false);
            $variable['user_editable'] = (bool) ($variable['user_editable'] ?? false);
            $variables[$variable['env_variable']] = $variable;
        }

        return $fields + ['variables' => $variables];
    }

    private function validateTextLengths(array $values): void
    {
        foreach ($values as $key => $value) {
            if (is_string($value) && strlen($value) > 65535) {
                throw ValidationException::withMessages([$key => 'The value exceeds the database text limit.']);
            }
        }
    }
}

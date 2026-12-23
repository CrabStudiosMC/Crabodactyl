<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Admin\Settings;

use Illuminate\Validation\Rule;
use Pterodactyl\Traits\Helpers\AvailableLanguages;
use Pterodactyl\Http\Requests\Admin\AdminFormRequest;

class BaseSettingsFormRequest extends AdminFormRequest
{
    use AvailableLanguages;

    public const PANEL_URL_RULES = ['required', 'string', 'max:2048', 'url:http,https', 'regex:~^https?://[^/?#@\\\\]+/?$~iD'];

    public function rules(): array
    {
        return [
            'app:name' => 'required|string|max:191',
            'app:url' => ['sometimes', ...self::PANEL_URL_RULES],
            'app:timezone' => 'sometimes|required|string|timezone',
            'pterodactyl:auth:2fa_required' => 'required|integer|in:0,1,2',
            'app:locale' => ['required', 'string', Rule::in(array_keys($this->getAvailableLanguages()))],
        ];
    }

    public function attributes(): array
    {
        return [
            'app:name' => 'Company Name',
            'app:url' => 'Panel URL',
            'app:timezone' => 'Time zone',
            'pterodactyl:auth:2fa_required' => 'Require 2-Factor Authentication',
            'app:locale' => 'Default Language',
        ];
    }
}

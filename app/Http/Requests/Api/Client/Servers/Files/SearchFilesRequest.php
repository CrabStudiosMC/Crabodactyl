<?php

namespace Pterodactyl\Http\Requests\Api\Client\Servers\Files;

use Pterodactyl\Models\Permission;
use Illuminate\Validation\Validator;
use Pterodactyl\Http\Requests\Api\Client\ClientApiRequest;

class SearchFilesRequest extends ClientApiRequest
{
    public function permission(): string
    {
        return Permission::ACTION_FILE_READ;
    }

    public function authorize(): bool
    {
        $mode = $this->query('mode', 'name');
        if (!in_array($mode, ['name', 'content'], true) || !parent::authorize()) {
            return false;
        }

        return $mode === 'name'
            || $this->user()->can(Permission::ACTION_FILE_READ_CONTENT, $this->route()->parameter('server'));
    }

    public function validationData(): array
    {
        return $this->query->all();
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $query = $this->query('query');
            // Laravel skips non-implicit rules for whitespace-only strings.
            if (is_string($query) && trim($query) === '' && ($query === '' || mb_strlen($query) > 256 || strpbrk($query, "\0\r\n") !== false)) {
                $validator->errors()->add('query', 'The query must contain 1 to 256 characters on a single line, without NUL characters.');
            }
        });
    }

    public function rules(): array
    {
        return [
            'query' => ['present', 'string', 'min:1', 'max:256', 'not_regex:/[\x00\r\n]/'],
            'mode' => 'sometimes|string|in:name,content',
            'case_sensitive' => 'sometimes|required|boolean',
            'directory' => ['sometimes', 'required', 'string', 'max:4096', static function (string $attribute, mixed $value, \Closure $fail): void {
                if (!is_string($value) || !str_starts_with($value, '/') || str_contains($value, "\0") || in_array('..', explode('/', $value), true)) {
                    $fail('The directory must be an absolute path within the server.');
                }
            }],
        ];
    }
}

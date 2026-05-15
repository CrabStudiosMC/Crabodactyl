<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Rules;

use Illuminate\Contracts\Validation\Rule;

class Username implements Rule
{
    /**
     * Regex to use when validating usernames.
     *
     * Boundary chars allow underscores so Minecraft usernames like "_Notch" or
     * "Notch_" pass; the body still allows dashes and periods for non-MC admins.
     */
    public const VALIDATION_REGEX = '/^[a-z0-9_]([\w\.-]+)[a-z0-9_]$/';

    /**
     * @param string $attribute
     */
    public function passes($attribute, $value): bool
    {
        return preg_match(self::VALIDATION_REGEX, mb_strtolower($value));
    }

    public function message(): string
    {
        return 'The :attribute must contain only letters, numbers, dashes, underscores, and periods, and must start and end with a letter, number, or underscore.';
    }

    /**
     * Convert the rule to a validation string. This is necessary to avoid
     * issues with Eloquence which tries to use this rule as a string.
     */
    public function __toString(): string
    {
        return 'p_username';
    }
}

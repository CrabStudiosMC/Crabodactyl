<?php

namespace Pterodactyl\Models\Filters;

use Illuminate\Support\Arr;
use Illuminate\Database\Eloquent\Builder;
use Spatie\QueryBuilder\Filters\FiltersPartial;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

class ActivityEventFilter extends FiltersPartial
{
    public function __invoke(Builder $query, mixed $value, string $property): void
    {
        if (is_array($value)) {
            $value = Arr::flatten($value);
            if (count($value) > 10) {
                throw new BadRequestHttpException('The event filter accepts at most 10 values.');
            }
        }

        parent::__invoke($query, $value, $property);
    }
}

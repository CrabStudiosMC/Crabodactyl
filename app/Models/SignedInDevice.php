<?php

namespace Pterodactyl\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;

class SignedInDevice extends Model
{
    use HasUuids, MassPrunable;

    public const SESSION_KEY = 'signed_in_device';

    public $timestamps = false;

    protected $guarded = ['id'];

    protected $casts = ['last_activity' => 'datetime', 'remember_until' => 'datetime'];

    public static function activeFor(int $userId): Builder
    {
        return static::query()->where('user_id', $userId)->where(function (Builder $query) {
            $query->where('last_activity', '>', now()->subMinutes(config('session.lifetime')))
                ->orWhere('remember_until', '>', now());
        });
    }

    public function prunable(): Builder
    {
        return static::query()->where('last_activity', '<=', now()->subMinutes(config('session.lifetime')))
            ->where(fn (Builder $query) => $query->whereNull('remember_until')->orWhere('remember_until', '<=', now()));
    }
}

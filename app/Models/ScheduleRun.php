<?php

namespace Pterodactyl\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $schedule_id
 * @property string $status
 * @property string $trigger
 * @property string|null $error_message
 * @property \Carbon\Carbon $started_at
 * @property \Carbon\Carbon|null $finished_at
 * @property Schedule $schedule
 */
class ScheduleRun extends Model
{
    public const RESOURCE_NAME = 'schedule_run';

    public const STATUS_RUNNING = 'running';
    public const STATUS_SUCCESS = 'success';
    public const STATUS_FAILED = 'failed';

    public const TRIGGER_MANUAL = 'manual';
    public const TRIGGER_CRON = 'cron';

    protected $table = 'schedule_runs';

    public $timestamps = false;

    protected $fillable = [
        'schedule_id',
        'status',
        'trigger',
        'error_message',
        'started_at',
        'finished_at',
    ];

    protected $casts = [
        'id' => 'integer',
        'schedule_id' => 'integer',
        'started_at' => 'datetime',
        'finished_at' => 'datetime',
    ];

    public static array $validationRules = [
        'schedule_id' => 'required|exists:schedules,id',
        'status' => 'required|string|in:running,success,failed',
        'trigger' => 'required|string|in:manual,cron',
        'error_message' => 'nullable|string',
        'started_at' => 'required|date',
        'finished_at' => 'nullable|date',
    ];

    public function schedule(): BelongsTo
    {
        return $this->belongsTo(Schedule::class);
    }

    public function isTerminal(): bool
    {
        return in_array($this->status, [self::STATUS_SUCCESS, self::STATUS_FAILED], true);
    }
}

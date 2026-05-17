<?php

namespace Pterodactyl\Services\Schedules;

use Carbon\CarbonImmutable;
use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Models\ElytraJob;
use Pterodactyl\Models\Server;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Exceptions\DisplayException;

class ScheduleRunService
{
    public function __construct(private ConnectionInterface $connection)
    {
    }

    public function startRun(Schedule $schedule, string $trigger): ?ScheduleRun
    {
        return $this->connection->transaction(function () use ($schedule, $trigger): ?ScheduleRun {
            $existing = ScheduleRun::query()
                ->where('schedule_id', $schedule->id)
                ->where('status', ScheduleRun::STATUS_RUNNING)
                ->lockForUpdate()
                ->first();

            if ($existing !== null) {
                if ($trigger === ScheduleRun::TRIGGER_MANUAL) {
                    throw new DisplayException('This schedule is already running.');
                }
                return null;
            }

            $run = ScheduleRun::create([
                'schedule_id' => $schedule->id,
                'status' => ScheduleRun::STATUS_RUNNING,
                'trigger' => $trigger,
                'started_at' => CarbonImmutable::now(),
            ]);

            $this->publishRunUpdated($run, $schedule->server);

            return $run;
        });
    }

    public function markFailed(ScheduleRun $run, string $errorMessage): void
    {
        $this->connection->transaction(function () use ($run, $errorMessage) {
            $fresh = ScheduleRun::query()->lockForUpdate()->find($run->id);
            if ($fresh === null || $fresh->isTerminal()) {
                return;
            }

            $fresh->update([
                'status' => ScheduleRun::STATUS_FAILED,
                'error_message' => $errorMessage,
                'finished_at' => CarbonImmutable::now(),
            ]);

            Schedule::where('id', $fresh->schedule_id)->update(['last_run_at' => $fresh->finished_at]);
            $fresh->refresh();
            $this->publishRunUpdated($fresh, $fresh->schedule->server);
        });
    }

    public function finalizeIfReady(int $runId): void
    {
        $this->connection->transaction(function () use ($runId) {
            $run = ScheduleRun::query()->lockForUpdate()->find($runId);
            if ($run === null || $run->isTerminal()) {
                return;
            }

            $hasPending = ElytraJob::query()
                ->where('job_data->schedule_run_id', $runId)
                ->whereNotIn('status', [
                    ElytraJob::STATUS_COMPLETED,
                    ElytraJob::STATUS_FAILED,
                    ElytraJob::STATUS_CANCELLED,
                ])
                ->exists();

            if ($hasPending) {
                return;
            }

            $now = CarbonImmutable::now();
            $run->update([
                'status' => ScheduleRun::STATUS_SUCCESS,
                'finished_at' => $now,
            ]);

            Schedule::where('id', $run->schedule_id)->update(['last_run_at' => $now]);
            $run->refresh();
            $this->publishRunUpdated($run, $run->schedule->server);
        });
    }

    private function publishRunUpdated(ScheduleRun $run, Server $server): void
    {
        $payload = [
            'schedule_id' => $run->schedule_id,
            'run' => [
                'id' => $run->id,
                'status' => $run->status,
                'trigger' => $run->trigger,
                'error_message' => $run->error_message,
                'started_at' => $run->started_at?->toAtomString(),
                'finished_at' => $run->finished_at?->toAtomString(),
            ],
        ];

        try {
            $server->events()->publish('schedule run updated', json_encode($payload));
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::debug('schedule run websocket publish failed', [
                'schedule_run_id' => $run->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    public function reapStale(): int
    {
        $timeoutMinutes = (int) config('schedules.run_timeout_minutes', 60);
        $cutoff = CarbonImmutable::now()->subMinutes($timeoutMinutes);

        $stale = ScheduleRun::query()
            ->where('status', ScheduleRun::STATUS_RUNNING)
            ->where('started_at', '<', $cutoff)
            ->get();

        $reaped = 0;
        foreach ($stale as $run) {
            $before = $run->status;
            $this->markFailed($run, sprintf(
                'Run timed out — no completion signal from daemon within %d minutes',
                $timeoutMinutes
            ));
            $run->refresh();
            if ($before !== $run->status) {
                $reaped++;
            }
        }

        return $reaped;
    }

    public function pruneOld(): int
    {
        $retentionDays = (int) config('schedules.run_retention_days', 30);
        $cutoff = CarbonImmutable::now()->subDays($retentionDays);

        return ScheduleRun::query()
            ->whereIn('status', [ScheduleRun::STATUS_SUCCESS, ScheduleRun::STATUS_FAILED])
            ->where('started_at', '<', $cutoff)
            ->delete();
    }
}

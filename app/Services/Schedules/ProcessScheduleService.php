<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Schedules;

use Pterodactyl\Models\Schedule;
use Pterodactyl\Models\ScheduleRun;
use Illuminate\Contracts\Bus\Dispatcher;
use Pterodactyl\Jobs\Schedule\RunTaskJob;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Repositories\Daemon\DaemonServerRepository;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Exceptions\Http\Server\ServerStateConflictException;

class ProcessScheduleService
{
    public function __construct(
        private Dispatcher $dispatcher,
        private DaemonServerRepository $serverRepository,
        private ScheduleRunService $runService,
    ) {
    }

    /**
     * @throws \Throwable
     */
    public function handle(Schedule $schedule, bool $now = false, ?int $triggeredBy = null): void
    {
        $server = $schedule->server()->with(['node', 'transfer'])->firstOrFail();
        if ($server->status !== null) {
            throw new ServerStateConflictException($server);
        }
        $server->validateCurrentState();

        $task = $schedule->tasks()->orderBy('sequence_id')->first();
        if (is_null($task)) {
            throw new DisplayException('Cannot process schedule for task execution: no tasks are registered.');
        }

        $trigger = $now ? ScheduleRun::TRIGGER_MANUAL : ScheduleRun::TRIGGER_CRON;
        $run = $this->runService->startRun($schedule, $trigger);
        if ($run === null) {
            return;
        }

        $schedule->update(['next_run_at' => $schedule->getNextRunDate()]);
        $task->update(['is_queued' => true]);

        $job = new RunTaskJob($task, $run->id, $now, $triggeredBy);

        if ($schedule->only_when_online) {
            try {
                $details = $this->serverRepository->setServer($server)->getDetails();
                $state = $details['state'] ?? 'offline';
                if (in_array($state, ['offline', 'stopping'])) {
                    $this->runService->markFailed($run, 'Server was offline; run skipped (only_when_online).');
                    $task->update(['is_queued' => false]);
                    return;
                }
            } catch (\Exception $exception) {
                $message = $exception instanceof DaemonConnectionException
                    ? 'Daemon connection failed while checking server state.'
                    : 'Failed to check server state: ' . $exception->getMessage();
                $this->runService->markFailed($run, $message);
                $task->update(['is_queued' => false]);
                return;
            }
        }

        if (!$now) {
            $this->dispatcher->dispatch($job->delay($task->time_offset));
        } else {
            try {
                $this->dispatcher->dispatchNow($job);
            } catch (\Exception $exception) {
                $job->failed($exception);
                throw $exception;
            }
        }
    }
}

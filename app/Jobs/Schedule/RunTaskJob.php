<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Jobs\Schedule;

use Illuminate\Support\Str;
use Illuminate\Auth\Access\AuthorizationException;
use Pterodactyl\Exceptions\Service\Backup\BackupFailedException;
use Pterodactyl\Jobs\Job;
use Pterodactyl\Models\ScheduleRun;
use Pterodactyl\Models\Task;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Backup;
use Pterodactyl\Models\Permission;
use Illuminate\Support\Facades\Log;
use Illuminate\Queue\SerializesModels;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\DispatchesJobs;
use Pterodactyl\Services\Elytra\ElytraJobService;
use Pterodactyl\Repositories\Daemon\DaemonPowerRepository;
use Pterodactyl\Repositories\Daemon\DaemonCommandRepository;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Exceptions\Http\Server\ServerStateConflictException;
use Pterodactyl\Services\Schedules\ScheduleRunService;

class RunTaskJob extends Job implements ShouldQueue
{
    use DispatchesJobs;
    use InteractsWithQueue;
    use SerializesModels;

    private ?ScheduleRunService $runService = null;

    // Older queued jobs have no initiator in their serialised payload.
    public ?int $triggeredBy = null;

    public function __construct(public Task $task, public int $scheduleRunId, public bool $manualRun = false, ?int $triggeredBy = null)
    {
        $this->queue = 'standard';
        $this->triggeredBy = $triggeredBy;
    }

    /**
     * Run the job and send actions to the daemon running the server.
     *
     * @throws \Throwable
     */
    public function handle(
        DaemonCommandRepository $commandRepository,
        ElytraJobService $elytraJobService,
        DaemonPowerRepository $powerRepository,
        ScheduleRunService $runService,
    ) {
        $this->runService = $runService;

        // Do not process a task that is not set to active, unless it's been manually triggered.
        if (!$this->task->schedule->is_active && !$this->manualRun) {
            $this->markTaskNotQueued();
            $runService->finalizeIfReady($this->scheduleRunId);

            return;
        }

        $server = $this->task->schedule->server()->with(['node', 'transfer'])->firstOrFail();
        if ($server->status !== null || $server->node->isUnderMaintenance() || $server->transfer !== null) {
            $this->failed(new ServerStateConflictException($server));

            return;
        }

        if ($this->manualRun && $this->triggeredBy === null) {
            $this->failed(new AuthorizationException('The manual run has no recorded initiator. Start it again to authorise it.'));

            return;
        }

        $actor = null;
        foreach (array_unique(array_filter([$this->task->delegated_actor_id, $this->triggeredBy])) as $userId) {
            $actor = User::find($userId);
            if ($actor === null || $actor->cannot(Permission::ACTION_SCHEDULE_UPDATE, $server) || !$this->task->userMayRunAction($actor, $server)) {
                $this->failed(new AuthorizationException('The user responsible for this task no longer has permission to run it.'));

                return;
            }
        }

        // Perform the provided task against the daemon.
        try {
            switch ($this->task->action) {
                case Task::ACTION_POWER:
                    $powerRepository->setServer($server)->send($this->task->payload);
                    break;
                case Task::ACTION_COMMAND:
                    $commandRepository->setServer($server)->send($this->task->payload);
                    break;
                case Task::ACTION_BACKUP:
                    // Pre-check stage: scheduled backups are submitted straight to Elytra, so
                    // the per-server backup limit is guarded here before the job is dispatched.
                    //
                    // When the server is at its limit we still allow the run *if* the automatic
                    // rotation will be able to free a slot afterwards — i.e. there are enough
                    // unlocked backups to delete. Locked backups are never touched, so a server
                    // whose limit is full of locked backups cannot take a new automatic backup
                    // until the user unlocks or deletes one.
                    if ($server->hasBackupCountLimit()) {
                        $needToFree = ($server->successfulBackupsCount() + 1) - $server->backup_limit;

                        if ($needToFree > 0 && $server->deletableBackupsCount() < $needToFree) {
                            Log::warning('Scheduled backup blocked: backup limit reached with no unlocked backups to free space', [
                                'task_id' => $this->task->id,
                                'schedule_id' => $this->task->schedule_id,
                                'server_id' => $server->id,
                                'backup_limit' => $server->backup_limit,
                            ]);

                            // TooManyBackupsException is currently scoped to daemon-level backup
                            // services, therefore BackupFailedException is used here to properly
                            // fail the scheduled task.
                            throw new BackupFailedException(
                                'The backup limit has been reached and there are no unlocked backups available to free up space. Unlock or delete a backup to allow automatic backups to continue.'
                            );
                        }
                    }

                    $affectedRows = Task::where('id', $this->task->id)
                        ->where('is_processing', false)
                        ->update(['is_processing' => true]);

                    if ($affectedRows === 0) {
                        Log::warning('Backup task already processing, skipping', [
                            'task_id' => $this->task->id,
                            'schedule_id' => $this->task->schedule_id,
                            'server_id' => $server->id,
                        ]);
                        break;
                    }

                    try {
                        $ignoredFiles = !empty($this->task->payload) ? explode(PHP_EOL, $this->task->payload) : [];

                        $elytraJobService->submitJob(
                            $server,
                            'backup_create',
                            [
                                'operation' => 'create',
                                'schedule_run_id' => $this->scheduleRunId,
                                // Mirror the manual-backup endpoint: prefer the node's configured
                                // backup disk over the global default, which may still be `wings`
                                // on legacy configs that elytra doesn't understand.
                                'adapter' => $server->node->backupDisk ?: config('backups.default', Backup::ADAPTER_RUSTIC_LOCAL),
                                'ignored' => implode("\n", $ignoredFiles),
                                'name' => 'Scheduled Backup - ' . now()->format('Y-m-d H:i'),
                                'is_automatic' => true,
                            ],
                            $actor ?? $server->user
                        );
                    } finally {
                        Task::where('id', $this->task->id)->update(['is_processing' => false]);
                        $this->task->schedule->touch();
                    }
                    break;
                default:
                    throw new \InvalidArgumentException('Invalid task action provided: ' . $this->task->action);
            }
        } catch (\Exception $exception) {
            // If this isn't a DaemonConnectionException on a task that allows for failures
            // throw the exception back up the chain so that the task is stopped.
            if (!($this->task->continue_on_failure && $exception instanceof DaemonConnectionException)) {
                throw $exception;
            }
        }

        $this->markTaskNotQueued();
        $this->task->schedule->touch();
        $this->queueNextTask();
    }

    public function failed(?\Exception $exception = null)
    {
        if ($this->task->action === Task::ACTION_BACKUP) {
            Task::where('id', $this->task->id)->update(['is_processing' => false]);
        }

        $this->markTaskNotQueued();

        $run = ScheduleRun::find($this->scheduleRunId);
        if ($run === null) {
            return;
        }

        $message = $exception?->getMessage() ?: 'Task failed without an explicit error message.';
        app(ScheduleRunService::class)->markFailed($run, Str::limit($message, 500));
    }

    private function queueNextTask()
    {
        /** @var Task|null $nextTask */
        $nextTask = Task::query()->where('schedule_id', $this->task->schedule_id)
            ->orderBy('sequence_id', 'asc')
            ->where('sequence_id', '>', $this->task->sequence_id)
            ->first();

        if (is_null($nextTask)) {
            ($this->runService ?? app(ScheduleRunService::class))->finalizeIfReady($this->scheduleRunId);
            return;
        }

        $nextTask->update(['is_queued' => true]);
        $this->dispatch((new self($nextTask, $this->scheduleRunId, $this->manualRun, $this->triggeredBy))->delay($nextTask->time_offset));
    }

    private function markTaskNotQueued()
    {
        $this->task->update(['is_queued' => false]);
    }
}

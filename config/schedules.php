<?php

return [
    /*
    | Minutes a schedule_run may sit in `running` before the reaper marks it
    | failed. Bump if you legitimately have backups that take longer.
    */
    'run_timeout_minutes' => env('SCHEDULE_RUN_TIMEOUT_MINUTES', 60),

    /*
    | Days of run history retained per schedule before the pruner deletes rows.
    */
    'run_retention_days' => env('SCHEDULE_RUN_RETENTION_DAYS', 30),
];

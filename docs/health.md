# Panel health

Point an uptime monitor at `GET /health`. It needs no session or API key and returns a single JSON field.

| HTTP | Body | Meaning |
| --- | --- | --- |
| 200 | `{"status":"healthy"}` | All required panel checks passed. |
| 503 | `{"status":"degraded"}` | A dependency failed or a required heartbeat is missing or stale. |

The monitor checks the database, the configured cache and any separate Redis connections used by the queue or sessions. The scheduler records a heartbeat every minute and sends a unique job to the default queue. The worker records the job's dispatch time so processing a backlog cannot make old work look fresh. Synchronous queues need no worker.

Run the usual minute-by-minute scheduler and a worker listening on the default queue. Both must share the panel's cache and clock. After deployment or a cache clear, allow a scheduler tick and a worker pass before expecting a healthy response. Heartbeats become stale after 180 seconds and expire after a day.

## Admin diagnostics

Open **Administration → Overview** at `/admin`. The page requires normal admin sign-in and two-factor checks. If the database or session store prevents sign-in, use the public monitor and service logs.

Only the admin page contacts Elytra. It checks up to five nodes per page in parallel with a two-second timeout per node. The page also shows recorded queue and Elytra failures from the past 24 hours, active jobs without updates for 30 minutes unless awaiting a retry, and the retained Rustic result for each server. A long-running job may still be making progress. Successful integrity results older than eight days are flagged as stale. Failures remain visible regardless of age.

These diagnostics do not change the public status. Refreshing the page does not run backup checks, retry jobs or contact nodes on other pages.

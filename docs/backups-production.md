# Production backup operations

Crabodactyl and Elytra store each server's backups in an encrypted Rustic repository. The Panel owns metadata, permissions, scheduling, job reconciliation, and repository credentials; Elytra owns repository I/O. A backup is usable only while both sides agree on its server UUID, adapter, snapshot ID, repository location, and password.

## Choosing storage

Local storage is the default. Persist Elytra’s `/var/lib/elytra/rustic-repos` volume. The standard path needs no additional settings. The cache lives at `/var/lib/elytra/rustic-cache`.

When upgrading, finish active jobs and update Elytra before changing mounts. Keep the existing host directories and change only the container destinations. Elytra recognises the old mount at `/var/lib/pterodactyl/rustic-repos`. If both locations contain data, local backup operations stop until only the intended repository is mounted and Elytra restarts. Custom paths still need to match on both sides.

For existing local development Compose projects, set `ELYTRA_CONFIG_DIR=./srv/pterodactyl/config` to reuse the old node configuration directory.

For S3, configure the panel once under **Admin → Settings → Backups**, then select **S3** in each node’s settings. The panel encrypts the saved configuration with `APP_KEY`. Each authorised node using S3 receives the same bucket credentials at runtime. Use a dedicated bucket and trust all nodes with access to it.

Alternatively, set `RUSTIC_S3_BUCKET`, `RUSTIC_S3_ACCESS_KEY_ID` and `RUSTIC_S3_SECRET_ACCESS_KEY` on the panel. Set the region, endpoint and prefix there too if required. Environment settings take precedence as a group, including legacy AWS credential fallbacks. Partial configuration disables the form and cannot use saved keys. Keep the destination identical when changing configuration sources. Elytra ignores old YAML storage switches.

## Non-negotiable repository identity

Back up the Panel database and `.env` before changing backup configuration. The following values are part of repository identity and must remain stable for the lifetime of existing backups:

- `APP_KEY`: the Rustic password is derived from the server UUID and this key. Rotating it without a migration makes every existing repository undecryptable.
- The server UUID: it scopes the password, local directory, S3 prefix, and snapshot tags.
- `RUSTIC_REPOSITORY_BASE_PATH` for local repositories.
- `RUSTIC_S3_BUCKET` and `RUSTIC_S3_PREFIX` for S3 repositories.

Changing a node’s backup storage affects new backups; it does not migrate old snapshots. Keep the old adapter and credentials available until its last snapshot has been removed and both prune passes have completed.

The repository-state migration backfills adapter identity from both live and soft-deleted Rustic backup rows. New create jobs persist that identity before contacting Elytra, so a failed first snapshot or later adapter switch cannot make a possible repository undiscoverable. A repository whose Panel rows were hard-deleted before this migration cannot be inferred from the database: inventory historical server prefixes before rollout and do not claim **Delete all** is authoritative for that server until the former adapter has been registered or its exact prefix has been independently verified empty.

Successful rows from retired `wings`, `elytra`, or legacy tar-based `s3` adapters are not Rustic snapshots. This release deliberately blocks Rustic **Delete all** while such rows exist rather than deleting only the new repository and lying about the old archive. Before rollout, verify the production database has no such live rows, or retire their artifacts using the version/storage driver that created them. Failed legacy metadata is removed only after the Rustic repository purge succeeds.

For local repositories, the Panel's `RUSTIC_REPOSITORY_BASE_PATH` and Elytra's `system.backups.rustic.local.repository_path` must resolve to the same absolute path inside the Elytra container. Put that path on a persistent host mount. Elytra deliberately refuses authoritative repository deletion when the Panel path and node safety root differ; this prevents a stale or compromised response from widening a recursive delete.

Do not replace the Rustic executable independently in a running container. Elytra currently pins Rustic `v0.11.4` by immutable image digest and validates the configured executable before accepting backup work. A newly built image contains the binary; a container restart does not download another binary. Before changing that pin, review both the upstream [release notes](https://github.com/rustic-rs/rustic/releases) and [breaking-change guide](https://rustic.cli.rs/docs/breaking_changes.html), then pass the historical local/S3 matrix below.

## S3 requirements

Use a dedicated bucket or an exclusive prefix and dedicated credentials. Elytra needs normal Rustic object access plus repository-destruction and version-cleanup access:

- list the bucket/prefix, read and write objects, and delete objects;
- list object versions and delete specific versions/delete markers when bucket versioning is enabled;
- list and abort incomplete multipart uploads;
- read bucket versioning state.

On AWS S3, the corresponding policy normally includes `s3:ListBucket`, `s3:GetBucketLocation`, `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucketVersions`, `s3:DeleteObjectVersion`, `s3:GetBucketVersioning`, `s3:ListBucketMultipartUploads`, `s3:ListMultipartUploadParts`, and `s3:AbortMultipartUpload`, scoped to the dedicated bucket/prefix as each action permits. Bucket-level actions use the bucket ARN; object and multipart-part actions use the object-prefix ARN. Some S3-compatible providers name or scope these permissions differently, so prove the policy with the disposable MinIO/provider lifecycle test rather than assuming a successful backup also proves deletion access.

This is a deployment migration requirement, not merely documentation. Update and test the node's IAM policy before deploying this release. Prune now checks `GetBucketVersioning`, version listing when applicable, and multipart-upload listing before invoking Rustic, so an old read/write-only policy fails before repository mutation. S3 has no read-only way to prove `DeleteObjectVersion` or `AbortMultipartUpload`; exercise the exact production role against a disposable prefix before rollout. If one of those operations is denied after Rustic has completed, the durable prune may be retried safely after fixing IAM. Delete-all also fails closed if it cannot list and permanently remove every current object, historical version, delete marker, and incomplete multipart upload. If the configured prefix changed historically, grant cleanup access to both the configured prefix and Elytra's legacy `rustic-repos/<server UUID>` prefix until the migration has been completed.

Restrict those permissions to the configured bucket and prefix wherever the provider supports it. Test the exact production IAM policy against a disposable repository before deployment. A provider can report an object as deleted while old versions remain billable, so monitor versioned bytes as well as current bytes. Configure an S3 lifecycle rule to abort incomplete multipart uploads, but do not add expiry rules for live Rustic repository objects.

Object Lock, legal holds, or retention policies can intentionally prevent Elytra from permanently deleting obsolete versions. Backups and reads remain safe, but prune/delete-all will fail closed until retention permits the required version deletions. Treat that as an explicit archive policy, not as a normal mutable backup bucket configuration.

### Optional object read endpoint

Set `RUSTIC_S3_READ_ENDPOINT` in the Panel environment to prefer a bucket-scoped HTTP download proxy, such as a Cloudflare Worker in front of a private Backblaze B2 bucket:

```dotenv
RUSTIC_S3_READ_ENDPOINT=https://backup-storage.example.com
```

Keep `RUSTIC_S3_ENDPOINT` pointed at the original S3 service. The read endpoint receives object keys relative to the bucket, for example `/rustic-repos/<server UUID>/config` and `/rustic-repos/<server UUID>/data/ab/<pack ID>`. Do not append the bucket or repository prefix to its URL. The proxy must support GET, HEAD and byte ranges, and supply its own upstream authentication. Elytra does not forward its S3 credentials to this endpoint. For the Backblaze sample Worker, use the existing bucket name, `RCLONE_DOWNLOAD=false` and `ALLOW_LIST_BUCKET=false`; keep the bucket private and restrict Worker access to the nodes' public IPv4 addresses. Caching is optional.

Elytra routes Rustic object reads through a temporary, authenticated loopback proxy, using IPv4 for the read endpoint. Uploads, object deletion, bucket listing and native version/multipart maintenance continue to use the original S3 service. The repository format, bucket, prefix and password remain unchanged. Deploy the updated Elytra binary before enabling the Panel setting, then rebuild the Panel configuration cache and restart its queue workers through the normal deployment process. Leaving the setting empty preserves direct S3 access.

Cloudflare is preferred, with automatic direct S3 fallback on connection errors, a 30-second response-header timeout, non-success HTTP responses, redirects or missing byte-range responses. Direct fallback can incur the provider's normal egress charges. If a Worker body fails after streaming starts, that response is aborted and Rustic's next request for the same object uses direct S3 for the remainder of that repository operation. Other objects still try Cloudflare first. Responses are never buffered in full or joined across upstreams; downstream cancellation does not disable Worker reads. Removing the setting returns future repository operations to direct S3 access without migrating data.

## Deploy and upgrade

Use this order for deployment:

1. Back up the Panel database, `.env` (especially `APP_KEY`), node configuration, and the Elytra durable job-state volume.
2. Stop creating, deleting, restoring, pruning, or downloading backups. Wait for existing Elytra jobs and callback reconciliation to finish.
3. Deploy Elytra first. Confirm its health endpoint and logs, and confirm the pinned `rustic --version` inside the running container.
4. Run Panel database migrations, deploy the Panel, restart queue workers, and ensure the Laravel scheduler is running every minute.
5. Create a small canary backup. Run the quick integrity check, download and extract it, restore it to a disposable server, and compare representative files.
6. Run a 5% data check on a representative S3 repository before reopening backup operations broadly. Full checks are intentionally background jobs and can take hours on large repositories.

Run exactly one Elytra writer for a node's repository and durable job-state volume. The per-server repository lease is process-local; two Elytra containers on separate state volumes, or an out-of-band Rustic process, do not see each other's lease. Do not use overlapping blue/green or rolling instances for the same node: drain backup work, stop the old process, acquire the shared durable-state lock with the new process, and only then resume. Never run `rustic prune` manually while Elytra is online. Violating this single-writer rule can race native S3 version cleanup with a live upload.

Before downgrading Elytra to a version without durable jobs, stop Elytra and run:

```bash
elytra jobs-ready-for-downgrade --config /etc/elytra/config.yml
```

Proceed only when it reports that downgrade is safe. Database and configuration backups are still required; a code rollback cannot undo a repository mutation that already committed.

## Delete and prune semantics

Deleting a backup forgets its snapshot. Rustic deliberately keeps newly unreferenced pack data for a safety grace period. The Panel records that maintenance is required, runs the first prune, and schedules a second pass after 24 hours. Therefore:

- physical S3 usage may remain high after deletion and the first successful prune;
- the UI reports repository bytes, not a fictional per-snapshot "reclaimable" total in a deduplicated repository;
- a successful first pass is not treated as fully clean until the follow-up pass completes;
- new backups during the grace period may reuse existing deduplicated data.

An optional per-server backup storage limit is enforced against the best physical repository total available to the Panel. Once the repository is at or above that limit, no new backup is admitted. Rustic deduplication makes the incremental physical size of a snapshot unknowable before it completes, so one backup admitted below the limit can finish above it. To bound that unavoidable overshoot, storage-limited servers may have only one backup creation in flight at a time; the next create is admitted only after the completed callback refreshes repository usage. Deleting snapshots does not necessarily free physical space immediately, so a server can remain over its limit until the required prune passes complete.

Prune can be network- and I/O-heavy. Elytra gives Rustic six hours by default (`ELYTRA_SYSTEM_BACKUPS_RUSTIC_PRUNE_TIMEOUT`), followed by a separate one-hour S3 version/multipart cleanup budget (`ELYTRA_SYSTEM_BACKUPS_RUSTIC_PRUNE_CLEANUP_TIMEOUT`). Authoritative delete-all receives a finite 24-hour ceiling (`ELYTRA_SYSTEM_BACKUPS_RUSTIC_DELETE_ALL_TIMEOUT`). The Panel's similarly named `RUSTIC_PRUNE_TIMEOUT` can seed generated node configuration, but the running node's local YAML/environment remains authoritative and cannot be changed through the Panel update API. All values are seconds. Alert on failed or overdue follow-up jobs rather than repeatedly launching another prune.

## Downloads and restores

Download and restore are separate operations. Download reconstructs the snapshot into a private staging tree on Elytra's configured persistent temporary volume and then streams that tree to the browser as `.tar.gz`; it never writes backup data into the live game server directory. Restore writes snapshot contents into the game server directory and may truncate it when requested.

Disk-backed download staging is intentional: it bounds RAM use and uses Rustic's compatibility-tested restore path for old repositories. Reserve enough free node disk for the complete uncompressed snapshot plus filesystem metadata and Elytra's safety allowance. Staging lives on a persistent Elytra volume and stale, Elytra-owned stages are cleaned after a crash; do not place it on a small container overlay filesystem.

The delivery archive honors `system.backups.compression_level`; the production default is parallel gzip level 1 (`best_speed`), capped at eight compression workers per download. `best_compression` trades substantially more CPU for a smaller transfer, while `none` still emits a valid `.tar.gz` container without deflate compression. Keep the Rustic cache and temporary volume on persistent mounts so container replacement does not discard useful index cache or strand space in an overlay layer. Elytra's generated S3 credential profiles are session-marked, permission-restricted, and stale profiles are removed safely at startup.

The final gzip archive is generated during the response rather than materialized as a second file. Its compressed length is therefore not known in advance, so Elytra cannot send an honest `Content-Length` and the browser cannot calculate a reliable percentage or ETA. The browser also receives no archive bytes while Rustic is rebuilding the staging tree. Reverse proxies must permit both that potentially long time-to-first-byte and the subsequent long-lived transfer.

This is a release gate for proxied node hostnames. Cloudflare's proxied HTTP route currently returns a 524 if the origin does not begin its response within the default 125-second Proxy Read Timeout. A 50–125 GB S3 snapshot can legitimately take much longer than that to stage even on a healthy node. Use a TLS-protected DNS-only/direct node hostname for browser downloads, or an Enterprise proxy timeout proven to exceed the worst measured staging time; otherwise large downloads are not production-safe. Do not try to solve this by sending arbitrary keepalive bytes into a tar stream. If a deployment needs immediate acknowledgement, resumable downloads, or exact browser progress, that requires a separate asynchronous prepare/poll/download design; it is not a property of the current compatibility path. See [Cloudflare's 524 documentation](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/).

Backup download URLs contain short-lived bearer tokens. Elytra redacts them from its own access and error logs, but the public node reverse proxy, CDN, and load balancer must also redact the `token` query parameter and avoid forwarding it to analytics systems.

Capacity errors refer to download staging, not a server restore. If a download is slow, measure separately:

- Rustic/S3 read throughput and latency from the node;
- CPU used by Rustic and gzip (one busy core can be the limit despite low host-wide CPU);
- temporary-volume write throughput and free space;
- node-to-browser throughput after staging completes;
- reverse-proxy buffering and timeout settings.

## Integrity checks and monitoring

Operator-triggered quick, 5%, and full checks run through Elytra's durable job queue. They must not depend on a browser, Cloudflare, or reverse-proxy request remaining open. A configuration/authentication failure is an integrity error, never "no repository" or healthy.

Elytra gives each integrity job a node-local 24-hour ceiling by default so a wedged S3 request cannot retain the server's repository lease indefinitely. Override it with `ELYTRA_SYSTEM_BACKUPS_RUSTIC_INTEGRITY_CHECK_TIMEOUT` (seconds) only when measured full checks legitimately need longer; zero or negative values fall back to 24 hours. Timeouts are terminal job failures and should alert operators.

Elytra's built-in daily index and weekly 5% cron checks currently execute directly rather than through the durable job manager. They are still lease-serialized and bounded by their process context, but a daemon restart cancels the current run and the check resumes only at its next schedule. Monitor those cron logs separately from durable `elytra_jobs`; do not interpret the absence of a Panel job row as proof that the scheduled check ran.

Monitor at minimum:

- failed, stuck, or unreconciled Panel `elytra_jobs`;
- daemon callback/outbox retry errors and durable job-state persistence errors;
- failed backup creation, restore, download staging, integrity, and prune jobs;
- `backup_repository_states` with overdue `follow_up_prune_due_at`;
- S3 current bytes, noncurrent-version bytes, delete markers, incomplete multipart uploads, request errors, and throttling;
- node temporary-volume free space and repository/cache I/O latency.

A missing Rustic executable degrades backup jobs but no longer prevents Elytra from managing otherwise healthy servers. By contrast, failure to acquire or safely parse the durable job-state file remains a daemon startup stop: another daemon process or an unknown interrupted restore cannot be ignored without risking live server data. Existing game containers are not deleted by that stop. Alert on it, preserve `jobs.json` and its lock/state directory, and investigate or restore the durable state from backup—never "fix" it by blindly deleting the file.

Run an automated canary create/check/download/extract cycle and a scheduled disposable restore. An integrity check alone does not prove the restore workflow or Panel metadata is correct.

## Deliberately starting a repository over

This destroys recovery history. Take a Panel database/config backup first and record the exact server UUID, bucket, and prefix.

1. Pause schedules and block new backup operations for the server.
2. Wait until its Elytra jobs are terminal and callbacks are reconciled.
3. Unlock any backups you truly intend to destroy.
4. Use the Panel's **Delete all** operation and wait for success. This keeps Panel rows, durable maintenance state, local/S3 objects, versions, and delete markers coordinated.
5. Verify the exact server prefix is empty, including noncurrent versions and delete markers. Never delete the whole shared bucket.
6. Create one new backup, run a quick and 5% integrity check, download/extract it, and perform a disposable restore before re-enabling schedules.

Do not delete Panel rows first and then manually empty S3 as a normal workflow. If a provider or IAM failure prevents the authoritative delete-all operation, preserve the database/config backup and investigate before making either side forget the other.

## Development/CI compatibility gate

Any Rustic or backup-format change must pass all of these before release:

- create with the previous supported Rustic version, then list/check/download/restore/append/forget/prune with the proposed version;
- repeat from every still-supported historical creator version whenever upstream reports format, metadata, restore, or configuration changes;
- the same sequence against real S3-compatible storage (CI uses pinned MinIO), not only a mocked repository;
- existing and fresh repository layouts, including a custom S3 prefix;
- daemon restart during each mutating operation and during disk-backed download staging;
- Panel callback replay/idempotency, delete-all/create exclusion, locked-backup enforcement, and missed-callback reconciliation;
- a browser-visible download and a disposable end-to-end restore.

Release notes must call out changes to repository identity, password derivation, on-disk/S3 layout, Rustic version, durable job-state schema, or required IAM permissions. Those are migrations, not ordinary implementation details.

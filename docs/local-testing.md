# Local Docker dependency upgrades

The MinIO server in `docker-compose.local.yml` builds from the pinned official
Community Edition source release. The build checks the MinIO client binary
against its published SHA-256 sum. The S3 API remains available for Rustic
backups and the MinIO client at `http://localhost:9000`. The embedded browser
console is disabled in this Compose stack.

## Migrate an existing MariaDB 10.5 volume

Stop writes to the panel database and take a logical dump of the `panel`
database with the MariaDB 10.5 client. Start MariaDB 12.3 with a fresh volume,
restore the dump and verify that the panel and queue worker can use the
restored database. Keep the original volume until the restored panel and
its data have been verified.

## Development daemon setup

For `docker-compose.develop.yml`, use your own Elytra configuration in
`../Elytra/config.dev.yml`. When bootstrapping a new daemon, supply
`ELYTRA_TOKEN_ID` and `ELYTRA_TOKEN` through your local environment.
Keep those values out of source control.

# Crabodactyl Docker image
## Release channels

Use `ghcr.io/crabstudiosmc/crabodactyl` with one of these tags.

| Tag | Contents |
| --- | --- |
| `v1.0.0-beta.1` | A specific beta. Pin a version for repeatable deployments. |
| `beta` | The most recently published beta. |
| `latest` | Stable releases only. Available after the first stable release. |
| `canary` | The latest build from `main`. Use `canary-<commit SHA>` to pin it. |

Beta panels check for newer betas and stable releases. Stable panels only check for stable releases. The panel never installs updates automatically.

## Requirements
This docker image requires some additional software to function. The software can either be provided in other containers (see the [docker-compose.yml](../../docker-compose.example.yml) as an example) or as existing instances.

Choose SQLite for a local file, or provide an empty MySQL, MariaDB or PostgreSQL database. This choice is for panel data. Game server databases are configured separately.

A caching software is required as well. We recommend the stock [Redis Image](https://hub.docker.com/_/redis/) image. You can choose any of the [supported options](#cache-drivers).

You can provide additional settings using a custom `.env` file or by setting the appropriate environment variables in the docker-compose file.

## Setup

Start the docker container and the required dependencies (either provide existing ones or start containers as well, see the [docker-compose.yml](../../docker-compose.example.yml) file as an example.

On a fresh database, open the panel URL and generate a setup key on the server.

```sh
docker compose exec panel php artisan p:setup:key
```

For standalone Docker, use `docker exec -it <container-id> php artisan p:setup:key`. The key expires after 30 minutes. Generating another one invalidates the previous key.

The wizard creates the first administrator and lets you choose starter packs or individual eggs. It saves the panel name, URL and time zone in the database unless `APP_ENVIRONMENT_ONLY=true`. Existing panels and automated installs that already created a user skip the wizard.

Set `DB_CONNECTION=setup` for a new installation to choose and test the database in the wizard. Keep this setting after installation. The panel encrypts the connection details with `APP_KEY` and saves them in `/app/var/setup/database.enc`. SQLite uses `/app/var/setup/panel.sqlite`. Persist and back up the entire `/app/var` volume and your application key. Run the setup key command as the web server user on non-Docker installations.

The wizard detects MySQL or MariaDB when it tests the connection. Under **Advanced**, keep the defaults or select the cache, queue and session drivers. A fresh wizard installation uses filesystem caching and sessions with a database queue unless configured otherwise. Redis connections are checked before setup finishes. Custom service settings are encrypted in /app/var/setup/services.enc and ignored in environment-only mode.

For automated deployments, set `DB_CONNECTION` to `mysql`, `mariadb`, `pgsql` or `sqlite` before starting the panel. The wizard shows the configured connection as read-only. Keep existing installations on their current connection.

## Environment Variables
There are multiple environment variables to configure the panel when not providing your own `.env` file, see the following table for details on each available option.

Note: If your `APP_URL` starts with `https://` you need to provide an `LE_EMAIL` as well so Certificates can be generated.

| Variable            | Description                                                                    | Required |
| ------------------- | ------------------------------------------------------------------------------ | -------- |
| `APP_URL`           | The URL the panel will be reachable with (including protocol)                  | yes      |
| `APP_TIMEZONE`      | Default time zone, editable in panel settings                                   | no       |
| `LE_EMAIL`          | The email used for letsencrypt certificate generation                          | yes      |
| `DB_CONNECTION`     | Database driver or `setup` for the wizard                                       | no       |
| `DB_HOST`           | Database server hostname                                                       | no       |
| `DB_PORT`           | Database port (5432 for PostgreSQL, 3306 for MySQL and MariaDB)                 | no       |
| `DB_DATABASE`       | Database name or absolute SQLite file path                                      | no       |
| `DB_USERNAME`       | Database user                                                                  | no       |
| `DB_PASSWORD`       | Database password                                                              | no       |
| `CACHE_DRIVER`      | The cache driver        (see [Cache drivers](#cache-drivers) for detais)       | yes      |
| `SESSION_DRIVER`    |                                                                                | yes      |
| `QUEUE_DRIVER`      |                                                                                | yes      |
| `REDIS_HOST`        | The hostname or IP address of the redis database                               | yes      |
| `REDIS_PASSWORD`    | The password used to secure the redis database                                 | maybe    |
| `REDIS_PORT`        | The port the redis database is using on the host                               | maybe    |
| `MAIL_DRIVER`       | The email driver (see [Mail drivers](#mail-drivers) for details)               | yes      |
| `MAIL_FROM`         | The email that should be used as the sender email                              | yes      |
| `MAIL_HOST`         | The host of your mail driver instance                                          | maybe    |
| `MAIL_PORT`         | The port of your mail driver instance                                          | maybe    |
| `MAIL_USERNAME`     | The username for your mail driver                                              | maybe    |
| `MAIL_PASSWORD`     | The password for your mail driver                                              | maybe    |


### Cache drivers
You can choose between different cache drivers depending on what you prefer.
We recommend redis when using docker as it can be started in a container easily.

| Driver   | Description                          | Required variables                                     |
| -------- | ------------------------------------ | ------------------------------------------------------ |
| redis    | host where redis is running          | `REDIS_HOST`                                           |
| redis    | port redis is running on             | `REDIS_PORT`                                           |
| redis    | redis database password              | `REDIS_PASSWORD`                                       |

### Mail drivers
You can choose between different mail drivers according to your needs.
Every driver requires `MAIL_FROM` to be set.

| Driver   | Description                          | Required variables                                            |
| -------- | ------------------------------------ | ------------------------------------------------------------- |
| mail     | uses the installed php mail          |                                                               |
| mandrill | [Mandrill](http://www.mandrill.com/) | `MAIL_USERNAME`                                               |
| postmark | [Postmark](https://postmarkapp.com/) | `MAIL_USERNAME`                                               |
| mailgun  | [Mailgun](https://www.mailgun.com/)  | `MAIL_USERNAME`, `MAIL_HOST`                                  |
| smtp     | Any SMTP server can be configured    | `MAIL_USERNAME`, `MAIL_HOST`, `MAIL_PASSWORD`, `MAIL_PORT`    |

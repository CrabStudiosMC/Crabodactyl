<p align="center">
  <img src="./.github/logo.png" alt="Crabodactyl" width="120">
</p>

<h1 align="center">Crabodactyl</h1>

<p align="center">
  <img src="https://crabodactyl.app/assets/hero.webp" alt="Crabodactyl panel preview" width="100%">
</p>

<p align="center">
  A game server management panel for the Elytra daemon.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-GPL--3.0--only-blue.svg" alt="GPL-3.0-only">
  <img src="https://img.shields.io/badge/PHP-8.4.1%2B-777BB4.svg" alt="PHP 8.4.1 or later">
  <img src="https://img.shields.io/badge/Laravel-13-FF2D20.svg" alt="Laravel 13">
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19">
</p>


Crabodactyl is a modified version of [Pyrodactyl](https://github.com/pyrodactyl-oss/pyrodactyl) — itself a performance- and UX-focused fork of [Pterodactyl](https://github.com/pterodactyl/panel) — extended with additional security hardening, a restored test suite, and quality-of-life improvements. It is powered by the **Elytra** daemon.

## Highlights

- **Encrypted, deduplicated backups**
  - Store only new or changed data across snapshots, locally or on S3.
  - Browse a snapshot and download just the files you need, from a single config to an entire Minecraft world.
  - Restore a full snapshot directly from the panel.
- **Modrinth integration**
  - Filter mods and plugins by Minecraft version and loader, then install them directly from the panel.
  - See which installed mods and plugins have updates available.
- **File manager with desktop shortcuts**
  - Paste files with `Ctrl+V`, drag in whole folders and use `Shift`-click to select a range.
  - Press `Ctrl+Shift+F` to search file names or contents across the server or within a folder.
  - Preview the first matching line in each file before opening it in the editor.
- **Searchable live console**
  - Search console output with `Ctrl+F` while the server is running.
  - Upload recent logs to [mclo.gs](https://mclo.gs) in one click and get a shareable link.
  - Track disk reads and writes alongside CPU, memory and network usage in real time.
- **Passkeys and signed-in devices**
  - Sign in with a fingerprint, face recognition or a password manager.
  - Review active sessions and sign out other devices remotely.
- **Infrastructure health and administration**
  - Spot unreachable nodes, check Elytra versions and see failed jobs on the admin overview.
  - Configure event webhooks across the panel.
  - Compare egg updates with your installed version and roll back to a previous revision.

## Tech stack

**Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, Turbo, built and managed with Bun.

**Backend:** Laravel 13 on PHP 8.4.1 or later.

## Lineage & credits

Crabodactyl builds on these projects.

- **[Pyrodactyl OSS](https://github.com/pyrodactyl-oss/pyrodactyl)** and **[Pyrohost Pyrodactyl](https://github.com/pyrohost/pyrodactyl)** — the performance- and UX-focused Pterodactyl fork this project is based on.
- **[Pterodactyl](https://github.com/pterodactyl/panel)** — the original open-source game-server management panel.

Thank you to their maintainers and contributors.

## Development

See [Local testing](./docs/local-testing.md) for daemon configuration and local service setup.

Crabodactyl uses [Bun](https://bun.sh) for the frontend toolchain and [Composer](https://getcomposer.org) for the backend.

```bash
# Install dependencies
bun install
composer install

# Start the Vite dev server
bun run dev

# Production build
bun run build

# Lint and build in one step
bun run ship
```

Run the backend test suite with:

```bash
php artisan test
```

## Licence

Pterodactyl® Copyright © 2015 - 2022 Dane Everitt and contributors.

Pyrodactyl™ Copyright © 2023 - Present Pyrodactyl-oss and Pyro, Inc., and contributors.

Crabodactyl is licensed under the [GNU General Public License v3.0 only](./LICENSE.md) (`GPL-3.0-only`).

See [Pyrodactyl’s Apache 2.0 licence](./LICENSE_APACHE), [Pterodactyl’s MIT licence](./LICENSE_MIT) and [NOTICE](./NOTICE) for upstream credits and the Dither Kit terms.

<p align="center">
  <img src="./.github/logo.png" alt="Crabodactyl" width="120">
</p>

<h1 align="center">Crabodactyl</h1>

<p align="center">
  A game server management panel for the Elytra daemon.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="License">
  <img src="https://img.shields.io/badge/PHP-8.4.1%2B-777BB4.svg" alt="PHP 8.4.1 or later">
  <img src="https://img.shields.io/badge/Laravel-13-FF2D20.svg" alt="Laravel 13">
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19">
</p>


Crabodactyl is a fork of [Pyrodactyl](https://github.com/pyrodactyl-oss/pyrodactyl) — itself a performance- and UX-focused fork of [Pterodactyl](https://github.com/pterodactyl/panel) — extended with additional security hardening, a restored test suite, and quality-of-life improvements. It is powered by the **Elytra** daemon.

## Highlights

### Elytra daemon & deduplicated backups
- Runs on the **Elytra** daemon, which replaces Pterodactyl Wings (Wings support has been removed).
- **Deduplicated, encrypted backups** powered by [rustic](https://rustic.cli.rs/), with fast incremental snapshots. Two drivers are available: `rustic_local` and `rustic_s3` (with optional hot/cold storage tiering).

### Performance (inherited from Pyrodactyl)
- Built with **Vite**, producing significantly **smaller bundles** than vanilla Pterodactyl and other forks.
- Smarter code splitting and chunking means each page loads only the resources it needs, on demand.

### Security hardening
- Patched npm and Composer/PHP security advisories, plus ongoing dependency updates via Dependabot.
- **Subresource Integrity (SRI) / integrity checks** for production builds (`vite-plugin-manifest-sri`).
- Hardened request validation — bounded server resource limits and file modes, element-wise validation of mount/transfer/allocation arrays, and gated server-operations endpoints.
- **XSS fixes** for Modrinth loader icons (rendered safely / sanitized inline).
- Applicable bug fixes backported from Pterodactyl Panel **1.13.0** and **1.14.0**.
- A **restored PHPUnit test suite** with a **GitHub Actions CI** workflow (`.github/workflows/tests.yaml`) that runs the suite against MariaDB on every push and pull request.

### User experience
- An **accessible, fully keyboard-navigable** interface — including context menus — designed with modern web accessibility guidelines in mind.
- **File manager** with **Ctrl+V paste-to-upload**, refreshed **drag-and-drop** uploads, and inline image/video/audio previews.
- **Advanced file search** across a server or the current folder and its subfolders, by name or literal text contents.
- **Console search** — search console output with Ctrl+F and an in-console search bar.
- **Modrinth integration** for browsing and installing mods.
- **Schedules** with task reordering.

See [`CHANGELOG.md`](./CHANGELOG.md) for upstream release notes.

## File search

The file manager's search box filters the open folder. Use the **Advanced search** button inside the search box (Ctrl/Cmd+Shift+F) to search file and folder names across the server, or within the current folder and its subfolders. Matches appear in the existing file list as a folder tree; clear the search to return to the open folder. Choose **File contents** to search supported UTF-8 text and configuration files; this requires both `file.read` and `file.read-content`. Content results show the first matching line per file and link to the editor.

Advanced search requires the matching Elytra daemon update. It scans on the node and returns matches rather than downloading file contents through the panel. Each server permits one active scan. Searches stop after 8 seconds, 100,000 entries or 200 results; content scans also limit files to 1 MiB and total reads to 64 MiB. Symbolic links, denied/unreadable paths and unsupported files are skipped, and traversal is limited to 128 folder levels. Results show skipped entries and any limit reached; narrow the query or folder scope when a scan is incomplete. These limits bound work without maintaining an index or reading archives and binary world data.

A local Linux ARM64 Docker benchmark with 4,000 world files and 500 plugin configurations (5,003 entries, 62.5 MiB of config text) averaged approximately **27 ms for name search** and **324 ms for content search** over three warm scans. Neither scan reached a limit. Production timings depend on storage and server load; these measurements establish local feasibility rather than a latency guarantee.

## Tech stack

**Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, Turbo, built and managed with Bun.

**Backend:** Laravel 13 on PHP 8.4.1 or later.

## Lineage & credits

Crabodactyl builds on these projects.

- **[Pyrodactyl OSS](https://github.com/pyrodactyl-oss/pyrodactyl)** and **[Pyrohost Pyrodactyl](https://github.com/pyrohost/pyrodactyl)** — the performance- and UX-focused Pterodactyl fork this project is based on.
- **[Pterodactyl](https://github.com/pterodactyl/panel)** — the original open-source game-server management panel.

Thank you to their maintainers and contributors.

## Installation

> [!NOTE]
> Windows is currently only supported for development purposes.

Crabodactyl shares its core architecture with Pterodactyl and Pyrodactyl. The general installation process is similar to those projects, but **the Crabodactyl-specific pieces (the Elytra daemon and rustic backups) differ from upstream**, so do not assume upstream documentation applies verbatim.
For fork-specific configuration details, follow this repository's documentation and migration notes closely.

For production Rustic/S3 configuration, upgrades, monitoring, pruning, reset, and rollback requirements, read [Production backup operations](./docs/backups-production.md) before enabling backups.


## Development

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

## License

Pterodactyl® Copyright © 2015 - 2022 Dane Everitt and contributors.

Pyrodactyl™ Copyright © 2023 - Present Pyrodactyl-oss and Pyro, Inc., and contributors.

Crabodactyl is released under the **Apache License 2.0**, inherited from Pyrodactyl. See [Apache 2.0](./LICENSE.md) and retain the [MIT notice for Pterodactyl](./LICENSE_MIT).

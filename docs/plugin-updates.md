# Plugin updates

The Modrinth installer stages updates for servers whose egg features identify
Paper, Purpur, Pufferfish or Folia (`plugin/paper`, for example). Selecting Paper
in the search filters does not enable staging on a different server type.

Updates to an existing plugin go into `plugins/update` by default. The running
plugin JAR stays untouched. Restart the server to apply the queued version; the
panel shows **Awaiting restart** until the staged file has been consumed. This
applies to single updates, **Update all**, and version-picker replacements.
New plugins still install directly into `plugins`.

The updater reads `settings.update-folder` from `bukkit.yml`, including custom
subdirectories inside `plugins`. A missing file or setting uses Paper's default
`update` folder. An empty setting disables staging and retains direct replacement,
as do server types outside the supported Paper family. Configuration or directory
read errors stop the update rather than silently overwriting a running plugin.
Paths outside `plugins`, and an update folder pointing at `plugins` itself, are
rejected. The installer uses the panel's existing standard `plugins` and
`bukkit.yml` locations; custom locations supplied through startup arguments are
not supported.

Staged files use the installed JAR's filename. This works with older loaders that
match filenames, and a later selection replaces the same queued file. Modern
Paper matches the plugin name inside the JAR. Paper does not compare version
numbers: choosing an older version deliberately queues a downgrade too. Multiple
installed copies must be resolved while the server is stopped before staging an
update.

Downloads first go into `/.pyro/plugin-updates`, outside Paper's update scan, and
move into the update folder only after completing. A previous queued version is
moved aside and kept until its replacement is in place. If that move fails, the
previous version is restored. If restoration also fails, the backup is retained
and its recovery path is shown in the error. The active JAR is never removed by
staging. Foreground downloads allow up to 15 minutes on the daemon
connection. The panel records a staged update only after that move. On refresh,
it checks the active file's hash before treating a missing staged file as applied,
so manually deleting a queued update does not falsely mark it installed.

References: [Paper's update guide](https://docs.papermc.io/paper/updating/#step-2-update-plugins),
[Bukkit configuration](https://docs.papermc.io/paper/reference/bukkit-configuration/#settings_update-folder),
[Paper's replacement implementation](https://github.com/PaperMC/Paper/blob/main/paper-server/src/main/java/io/papermc/paper/plugin/provider/source/FileProviderSource.java),
and [older Bukkit filename matching](https://github.com/Bukkit/Bukkit/blob/master/src/main/java/org/bukkit/plugin/SimplePluginManager.java).

Run the focused regression suites:

```sh
bun test tests/frontend
```

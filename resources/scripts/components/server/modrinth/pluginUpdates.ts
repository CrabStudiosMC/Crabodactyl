import { isAxiosError } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { parse } from 'yaml';

import http from '@/api/http';
import createDirectory from '@/api/server/files/createDirectory';
import deleteFiles from '@/api/server/files/deleteFiles';
import getFileContents from '@/api/server/files/getFileContents';
import loadDirectory from '@/api/server/files/loadDirectory';
import renameFiles from '@/api/server/files/renameFiles';

export const supportsPaperUpdates = (features: string[]): boolean =>
    features.some((feature) => /^(plugin\/)?(paper|purpur|pufferfish|folia)$/.test(feature.trim().toLowerCase()));

const isMissing = (error: unknown): boolean => isAxiosError(error) && error.response?.status === 404;

/** Resolve Paper's update folder without falling back to live replacement on a read failure. */
export const getPluginUpdateDirectory = async (uuid: string): Promise<string | null> => {
    let contents: string;
    try {
        contents = await getFileContents(uuid, '/bukkit.yml');
    } catch (error) {
        if (isMissing(error)) return '/plugins/update';
        throw new Error(
            'Could not read bukkit.yml to determine the plugin update folder. No plugin files were changed.',
        );
    }

    const config = parse(contents);
    const folder = config?.settings?.['update-folder'] ?? 'update';
    if (typeof folder === 'string' && folder.trim() === '') return null;
    if (
        typeof folder !== 'string' ||
        folder.startsWith('/') ||
        folder.includes('\\') ||
        folder.split('/').some((part) => part === '..')
    ) {
        throw new Error('The plugin updater requires settings.update-folder to name a folder inside plugins.');
    }
    const parts = folder.split('/').filter((part) => part !== '' && part !== '.');
    if (parts.length === 0) {
        throw new Error('The plugin update folder must be different from the plugins folder.');
    }
    return `/plugins/${parts.join('/')}`;
};

const filenameStem = (name: string): string => {
    const base = name.replace(/\.jar$/i, '');
    const match = base.match(/^(.+?)[-_]?\d/);
    return (match?.[1] ?? base).toLowerCase().replace(/[-_]+$/, '');
};

interface InstallFileOptions {
    uuid: string;
    directory: string;
    eggFeatures: string[];
    file: { url: string; filename: string };
    replaceFiles?: string[];
    autoReplace?: boolean;
    confirmReplace?: (existing: string[]) => Promise<boolean>;
}

/** Shared by single updates, bulk updates and version-picker replacements. */
export const installModFile = async ({
    uuid,
    directory,
    eggFeatures,
    file,
    replaceFiles,
    autoReplace,
    confirmReplace,
}: InstallFileOptions): Promise<{
    directory: string;
    filename: string;
    pendingUpdate: boolean;
    replaced: number;
} | null> => {
    const paper = directory === '/plugins' && supportsPaperUpdates(eggFeatures);
    let existingNames: string[] = [];
    try {
        existingNames = (await loadDirectory(uuid, directory))
            .filter((entry) => entry.isFile && entry.name.toLowerCase().endsWith('.jar'))
            .map((entry) => entry.name);
    } catch (error) {
        // A fresh server may not have a plugins directory yet. Other failures on
        // Paper must not turn an update into an overwrite of a running JAR.
        if (paper && !isMissing(error)) throw error;
    }

    const matches = existingNames.filter(
        (name) =>
            name === file.filename ||
            (replaceFiles?.length ? replaceFiles.includes(name) : filenameStem(name) === filenameStem(file.filename)),
    );
    const updateDirectory = paper && matches.length > 0 ? await getPluginUpdateDirectory(uuid) : null;
    const conflicts = matches.filter((name) => name !== file.filename);

    if (conflicts.length > 0 && !autoReplace) {
        if (!confirmReplace) {
            throw new Error(
                `An older version may already be installed (${conflicts.join(', ')}). Open the version picker to replace.`,
            );
        }
        if (!(await confirmReplace(conflicts))) return null;
    }

    let filename = file.filename;
    if (updateDirectory) {
        if (matches.length > 1) {
            throw new Error(
                'Multiple installed JARs match this plugin. Remove the duplicate while the server is stopped before queuing an update.',
            );
        }
        // Old Paper loaders match filenames; modern Paper matches plugin names.
        // Keeping the installed name also replaces a previously queued version.
        filename = matches[0]!;
        await createDirectory(uuid, '/plugins', updateDirectory.slice('/plugins/'.length));
    } else if (conflicts.length > 0) {
        await deleteFiles(uuid, directory, conflicts);
    }

    const target = updateDirectory ?? directory;
    if (updateDirectory) {
        // Paper inspects the update folder at startup, so even an incomplete
        // download must stay outside it until it can be moved into place.
        const temporaryDirectory = '/.pyro/plugin-updates';
        const temporaryFilename = `${uuidv4()}.jar`;
        const backupFilename = `${temporaryFilename}.previous`;
        const queuedPath = `${target}/${filename}`;
        const backupPath = `${temporaryDirectory}/${backupFilename}`;
        let backedUp = false;
        await createDirectory(uuid, '/.pyro', 'plugin-updates');
        try {
            await http.post(
                `/api/client/servers/elytra/${uuid}/files/pull`,
                { url: file.url, directory: temporaryDirectory, filename: temporaryFilename, foreground: true },
                { timeout: 16 * 60 * 1000 },
            );
            // Elytra refuses to rename over an existing file. Keep the previous
            // queued JAR outside Paper's scan until its replacement is in place.
            const queued = await loadDirectory(uuid, target);
            if (queued.some((entry) => entry.isFile && entry.name === filename)) {
                await renameFiles(uuid, '/', [{ from: queuedPath, to: backupPath }]);
                backedUp = true;
            }
            await renameFiles(uuid, '/', [{ from: `${temporaryDirectory}/${temporaryFilename}`, to: queuedPath }]);
        } catch (error) {
            let failure = error;
            if (backedUp) {
                try {
                    await renameFiles(uuid, '/', [{ from: backupPath, to: queuedPath }]);
                } catch {
                    // Never delete the recoverable copy if the daemon cannot restore it.
                    failure = new Error(
                        `The replacement failed and the previous queued update could not be restored. It is preserved at ${backupPath}. Restore it to ${queuedPath} before restarting the server.`,
                        { cause: error },
                    );
                }
            }
            try {
                await deleteFiles(uuid, temporaryDirectory, [temporaryFilename]);
            } catch {
                // A leftover temporary download cannot be loaded by Paper.
            }
            throw failure;
        }
        if (backedUp) {
            try {
                await deleteFiles(uuid, temporaryDirectory, [backupFilename]);
            } catch {
                // The replacement is queued successfully; a leftover backup is harmless.
            }
        }
    } else {
        await http.post(`/api/client/servers/elytra/${uuid}/files/pull`, {
            url: file.url,
            directory: target,
            filename,
            foreground: false,
        });
    }

    return { directory: target, filename, pendingUpdate: !!updateDirectory, replaced: conflicts.length };
};

import { isAxiosError } from 'axios';

import getFileContents from '@/api/server/files/getFileContents';
import hashFiles from '@/api/server/files/hashFiles';
import loadDirectory from '@/api/server/files/loadDirectory';
import saveFileContents from '@/api/server/files/saveFileContents';

/**
 * Location of the manifest, relative to the server root. The file-write API
 * creates parent directories implicitly, so we don't need to create `.pyro/`
 * ourselves.
 */
export const MANIFEST_PATH = '/.pyro/versions.json';

/**
 * A single tracked mod/plugin. `sha1`, `size` and `mtime` form the cache that
 * lets the Installed view avoid re-hashing a jar that hasn't changed on disk.
 * `size`/`mtime` may be null when an entry was written by the installer (which
 * doesn't know the on-disk file stats yet); the reconcile step fills them in.
 */
export interface ManifestEntry {
    projectId: string;
    versionId: string;
    filename: string;
    directory: string;
    sha1: string;
    size: number | null;
    mtime: string | null;
    loader: string | null;
    gameVersion: string | null;
    name: string | null;
    iconUrl: string | null;
    installedAt: string;
    /** An update staged for Paper to apply at the next server start. */
    pendingUpdate?: boolean;
}

export interface PluginManifest {
    version: 1;
    mods: ManifestEntry[];
}

const emptyManifest = (): PluginManifest => ({ version: 1, mods: [] });

const isManifestEntry = (value: unknown): value is ManifestEntry => {
    if (typeof value !== 'object' || value === null) return false;
    const v = value as Record<string, unknown>;
    return (
        typeof v.projectId === 'string' &&
        typeof v.versionId === 'string' &&
        typeof v.filename === 'string' &&
        typeof v.directory === 'string' &&
        typeof v.sha1 === 'string'
    );
};

/**
 * Reads and parses `.pyro/versions.json`. Tolerates a missing or corrupt file
 * by returning an empty manifest, so callers never have to special-case the
 * first-run / hand-edited cases.
 */
export const readManifest = async (uuid: string): Promise<PluginManifest> => {
    let raw: string;
    try {
        raw = await getFileContents(uuid, MANIFEST_PATH);
    } catch (error) {
        if (isAxiosError(error) && error.response?.status === 404) return emptyManifest();
        // Do not let a temporary read failure overwrite tracked updates.
        throw error;
    }

    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return emptyManifest();
        const mods = (parsed as Record<string, unknown>).mods;
        if (!Array.isArray(mods)) return emptyManifest();
        return { version: 1, mods: mods.filter(isManifestEntry) };
    } catch {
        return emptyManifest();
    }
};

/**
 * Serializes and writes the manifest back to disk (pretty-printed for human
 * readability). The write endpoint creates `.pyro/` if it doesn't exist.
 */
export const writeManifest = async (uuid: string, manifest: PluginManifest): Promise<void> => {
    await saveFileContents(uuid, MANIFEST_PATH, JSON.stringify(manifest, null, 2));
};

/**
 * Inserts or replaces the entry matching the same `directory` + `filename`.
 * Returns a NEW manifest object (does not mutate the input).
 */
export const upsertEntry = (manifest: PluginManifest, entry: ManifestEntry): PluginManifest => {
    const mods = manifest.mods.filter((m) => !(m.directory === entry.directory && m.filename === entry.filename));
    mods.push(entry);
    return { version: 1, mods };
};

/**
 * Removes the entry matching the given `directory` + `filename`, if present.
 * Returns a NEW manifest object (does not mutate the input).
 */
export const removeEntry = (manifest: PluginManifest, directory: string, filename: string): PluginManifest => ({
    version: 1,
    mods: manifest.mods.filter((m) => !(m.directory === directory && m.filename === filename)),
});

/**
 * Paper consumes staged updates during startup. A missing staged file alone
 * cannot confirm an update: it may also have been removed by hand.
 */
export const reconcilePendingUpdates = async (uuid: string, manifest: PluginManifest): Promise<PluginManifest> => {
    const pending = manifest.mods.filter((entry) => entry.pendingUpdate);
    if (pending.length === 0) return manifest;

    const directories = [...new Set(pending.map((entry) => entry.directory))];
    const listed = await Promise.all(
        directories.map(async (directory) => {
            try {
                const files = await loadDirectory(uuid, directory);
                return [directory, new Set(files.filter((file) => file.isFile).map((file) => file.name))] as const;
            } catch (error) {
                // Only an explicit missing directory means the staged files are gone.
                return [
                    directory,
                    isAxiosError(error) && error.response?.status === 404 ? new Set<string>() : null,
                ] as const;
            }
        }),
    );
    const filesByDirectory = new Map(listed);
    const missing = pending.filter((entry) => {
        const files = filesByDirectory.get(entry.directory);
        return files !== null && files !== undefined && !files.has(entry.filename);
    });
    if (missing.length === 0) return manifest;

    try {
        const { hashes } = await hashFiles(
            uuid,
            missing.map((entry) => `/plugins/${entry.filename}`),
        );
        let reconciled = manifest;
        for (const entry of missing) {
            const activeHash = hashes[`/plugins/${entry.filename}`];
            // An unreadable active file is inconclusive; retry on the next refresh.
            if (!activeHash) continue;
            reconciled = removeEntry(reconciled, entry.directory, entry.filename);
            if (activeHash === entry.sha1) {
                reconciled = upsertEntry(reconciled, {
                    ...entry,
                    directory: '/plugins',
                    pendingUpdate: undefined,
                    size: null,
                    mtime: null,
                });
            }
        }
        return reconciled;
    } catch {
        return manifest;
    }
};

/** Refreshes queued update state without scanning or identifying every plugin. */
export const readReconciledManifest = async (uuid: string): Promise<PluginManifest> => {
    const manifest = await readManifest(uuid);
    const reconciled = await reconcilePendingUpdates(uuid, manifest);
    if (reconciled !== manifest) {
        try {
            await writeManifest(uuid, reconciled);
        } catch (error) {
            console.error('Failed to write plugin manifest:', error);
        }
    }
    return reconciled;
};

import getFileContents from '@/api/server/files/getFileContents';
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
    } catch {
        // Missing file (404) or any other read failure -> treat as empty.
        return emptyManifest();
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
    const mods = manifest.mods.filter(
        (m) => !(m.directory === entry.directory && m.filename === entry.filename),
    );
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

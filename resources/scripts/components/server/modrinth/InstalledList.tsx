import { Box } from '@gravity-ui/icons';
import { isAxiosError } from 'axios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import Modal from '@/components/elements/Modal';
import Spinner from '@/components/elements/Spinner';
import { TableEmptyStateContent } from '@/components/elements/TableEmptyState';

import hashFiles from '@/api/server/files/hashFiles';
import loadDirectory, { FileObject } from '@/api/server/files/loadDirectory';

import { ServerContext } from '@/state/server';

import InstalledModRow, { InstalledRow } from './InstalledModRow';
import { ModrinthService } from './config';
import { getAvailableLoaders, getLoaderType } from './eggfeatures';
import {
    ManifestEntry,
    PluginManifest,
    readManifest,
    reconcilePendingUpdates,
    upsertEntry,
    writeManifest,
} from './pluginManifest';
import { useInstallMod } from './useInstallMod';

interface DiskJar {
    directory: string;
    filename: string;
    path: string;
    size: number;
    mtime: string;
}

/** A failed listing must not erase tracked entries from the manifest. */
const listJars = async (uuid: string, directory: string): Promise<FileObject[]> => {
    try {
        return await loadDirectory(uuid, directory);
    } catch (error) {
        if (isAxiosError(error) && error.response?.status === 404) return [];
        throw error;
    }
};

const InstalledList = () => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const eggFeatures = ServerContext.useStoreState((s) => s.server.data?.eggFeatures || []);
    const { install, installing, autoVersion } = useInstallMod();

    const loaderType = useMemo(() => getLoaderType(eggFeatures), [eggFeatures]);
    const autoLoaders = useMemo(() => getAvailableLoaders(eggFeatures), [eggFeatures]);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [rows, setRows] = useState<InstalledRow[]>([]);
    const [bulkUpdating, setBulkUpdating] = useState(false);
    const [confirmAllOpen, setConfirmAllOpen] = useState(false);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const manifest = await reconcilePendingUpdates(uuid, await readManifest(uuid));

            // 1. Include tracked staging directories, including custom Paper paths.
            const directories = [
                ...new Set([
                    ...(loaderType === 'plugin'
                        ? ['/plugins']
                        : loaderType === 'mod'
                          ? ['/mods']
                          : ['/plugins', '/mods']),
                    ...manifest.mods.filter((entry) => entry.pendingUpdate).map((entry) => entry.directory),
                ]),
            ];

            // List each directory and keep only *.jar files.
            const diskJars: DiskJar[] = [];
            for (const directory of directories) {
                const entries = await listJars(uuid, directory);
                for (const f of entries) {
                    if (f.isFile && f.name.toLowerCase().endsWith('.jar')) {
                        diskJars.push({
                            directory,
                            filename: f.name,
                            path: `${directory}/${f.name}`,
                            size: f.size,
                            mtime: f.modifiedAt.toISOString(),
                        });
                    }
                }
            }

            // 2. Index the reconciled manifest.
            const entryByPath = new Map<string, ManifestEntry>();
            for (const m of manifest.mods) {
                entryByPath.set(`${m.directory}/${m.filename}`, m);
            }

            // 3. Reconcile + cache: decide which jars need (re)hashing.
            //    Unchanged (size+mtime match) -> reuse cached sha1, no hashing.
            const needHashing: string[] = [];
            // sha1 we already know per disk path (from a valid cache hit).
            const knownSha1: Record<string, string> = {};
            for (const jar of diskJars) {
                const cached = entryByPath.get(jar.path);
                const cacheValid =
                    !!cached &&
                    cached.size === jar.size &&
                    cached.mtime === jar.mtime &&
                    cached.size !== null &&
                    cached.mtime !== null;
                if (cacheValid && cached) {
                    knownSha1[jar.path] = cached.sha1;
                } else {
                    needHashing.push(jar.path);
                }
            }

            // 4. Hash the changed/new jars in ONE call.
            if (needHashing.length > 0) {
                const { hashes } = await hashFiles(uuid, needHashing);
                for (const jar of diskJars) {
                    const h = hashes[jar.path];
                    if (h) knownSha1[jar.path] = h;
                }
            }

            // 5. Identify freshly-hashed jars (and any cached entries missing
            //    project info) via /version_files. We resolve every distinct
            //    sha1 we know about in one batched call.
            const allSha1s = Array.from(new Set(Object.values(knownSha1)));
            const versionByHash = allSha1s.length > 0 ? await ModrinthService.getVersionsFromHashes(allSha1s) : {};

            // 5b. Resolve project display name + icon. Version lookups carry
            //     neither, so bulk-fetch the projects for every id we know about.
            const projectIds = new Set<string>();
            for (const v of Object.values(versionByHash)) {
                if (v.project_id) projectIds.add(v.project_id);
            }
            for (const m of manifest.mods) {
                if (m.projectId) projectIds.add(m.projectId);
            }
            const projectInfo = projectIds.size > 0 ? await ModrinthService.getProjects(Array.from(projectIds)) : {};

            // 6. Rebuild the manifest cache: upsert identified jars, drop entries
            //    whose file no longer exists on disk. Written back ONCE below.
            const diskPaths = new Set(diskJars.map((j) => j.path));
            let nextManifest: PluginManifest = { version: 1, mods: [] };
            // Keep entries that still exist on disk; we re-derive them below.
            for (const m of manifest.mods) {
                if (
                    m.pendingUpdate ||
                    !directories.includes(m.directory) ||
                    diskPaths.has(`${m.directory}/${m.filename}`)
                ) {
                    nextManifest = upsertEntry(nextManifest, m);
                }
            }

            const builtRows: InstalledRow[] = [];
            for (const jar of diskJars) {
                const sha1 = knownSha1[jar.path];
                const cached = entryByPath.get(jar.path);
                const version = sha1 ? versionByHash[sha1] : undefined;

                if (sha1 && version) {
                    const proj =
                        (version.project_id ? projectInfo[version.project_id] : undefined) ??
                        (cached?.projectId ? projectInfo[cached.projectId] : undefined);
                    const iconUrl = proj?.icon_url ?? cached?.iconUrl ?? null;
                    const name = proj?.title ?? cached?.name ?? jar.filename.replace(/\.jar$/i, '');
                    const loader =
                        version.loaders.find((l) => autoLoaders.includes(l)) ??
                        version.loaders[0] ??
                        cached?.loader ??
                        null;
                    const gameVersion =
                        (autoVersion && version.game_versions.includes(autoVersion) ? autoVersion : null) ??
                        version.game_versions[0] ??
                        cached?.gameVersion ??
                        null;

                    nextManifest = upsertEntry(nextManifest, {
                        projectId: version.project_id ?? cached?.projectId ?? '',
                        versionId: version.id,
                        filename: jar.filename,
                        directory: jar.directory,
                        sha1,
                        size: jar.size,
                        mtime: jar.mtime,
                        loader,
                        gameVersion,
                        name,
                        iconUrl,
                        installedAt: cached?.installedAt ?? new Date().toISOString(),
                        pendingUpdate: cached?.pendingUpdate,
                    });

                    builtRows.push({
                        path: jar.path,
                        directory: jar.directory,
                        filename: jar.filename,
                        name,
                        iconUrl,
                        projectId: version.project_id ?? cached?.projectId ?? null,
                        currentVersionNumber: version.version_number,
                        update: null,
                        unmanaged: false,
                        pendingUpdate: cached?.pendingUpdate,
                    });
                } else {
                    // Unidentified jar (no Modrinth match) -> unmanaged. We still
                    // refresh its size/mtime cache if it was previously tracked,
                    // but mark the row as unmanaged.
                    if (cached && sha1) {
                        nextManifest = upsertEntry(nextManifest, {
                            ...cached,
                            sha1,
                            size: jar.size,
                            mtime: jar.mtime,
                        });
                    }
                    builtRows.push({
                        path: jar.path,
                        directory: jar.directory,
                        filename: jar.filename,
                        name: cached?.name ?? jar.filename.replace(/\.jar$/i, ''),
                        iconUrl: cached?.iconUrl ?? null,
                        projectId: cached?.projectId ?? null,
                        currentVersionNumber: null,
                        update: null,
                        unmanaged: true,
                        pendingUpdate: cached?.pendingUpdate,
                    });
                }
            }

            // Persist the reconciled manifest once.
            try {
                await writeManifest(uuid, nextManifest);
            } catch (writeErr) {
                console.error('Failed to write plugin manifest:', writeErr);
            }

            // 7. Update check: one /version_files/update call for all known sha1s.
            const serverLoaders = autoLoaders.length > 0 ? autoLoaders : [];
            const serverGameVersions = autoVersion ? [autoVersion] : [];
            const queuedProjects = new Set(
                nextManifest.mods.filter((entry) => entry.pendingUpdate).map((entry) => entry.projectId),
            );
            if (allSha1s.length > 0 && serverLoaders.length > 0 && serverGameVersions.length > 0) {
                try {
                    const updates = await ModrinthService.checkUpdates(allSha1s, serverLoaders, serverGameVersions);
                    for (const row of builtRows) {
                        if (
                            row.unmanaged ||
                            row.pendingUpdate ||
                            (row.projectId && queuedProjects.has(row.projectId))
                        ) {
                            continue;
                        }
                        const sha1 = knownSha1[row.path];
                        if (!sha1) continue;
                        const latest = updates[sha1];
                        const current = sha1 ? versionByHash[sha1] : undefined;
                        if (latest && current && latest.id !== current.id) {
                            row.update = latest;
                        }
                    }
                } catch (updateErr) {
                    // An update-check failure shouldn't blank the list.
                    console.error('Update check failed:', updateErr);
                }
            }

            const stagedProjects = new Set(builtRows.filter((row) => row.pendingUpdate).map((row) => row.projectId));
            setRows(
                builtRows
                    .filter((row) => row.pendingUpdate || !row.projectId || !stagedProjects.has(row.projectId))
                    .map((row) => ({
                        ...row,
                        pendingUpdate: row.pendingUpdate || (!!row.projectId && queuedProjects.has(row.projectId)),
                    })),
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load installed plugins');
        } finally {
            setLoading(false);
        }
    }, [uuid, loaderType, autoLoaders, autoVersion]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    // All installed filenames belonging to a given Modrinth project — so an
    // update removes every old copy of that mod, even ones whose filename
    // scheme differs from the new version (e.g. SimpleRPC-Universal-3.3.3.jar
    // -> SimpleRPC-4.1.2.jar).
    const projectFilenames = useCallback(
        (projectId: string | null): string[] =>
            projectId ? rows.filter((r) => r.projectId === projectId).map((r) => r.filename) : [],
        [rows],
    );

    const handleUpdate = useCallback(
        async (row: InstalledRow) => {
            if (!row.update || !row.projectId || row.pendingUpdate) return;
            await install(row.projectId, row.name, {
                version: row.update,
                iconUrl: row.iconUrl,
                autoReplace: true,
                replaceFiles: projectFilenames(row.projectId),
            });
            await refresh();
        },
        [install, refresh, projectFilenames],
    );

    const updatable = useMemo(() => rows.filter((r) => r.update !== null && r.projectId && !r.pendingUpdate), [rows]);

    const handleUpdateAll = useCallback(async () => {
        if (updatable.length === 0) return;
        setBulkUpdating(true);
        const total = updatable.length;
        const toastId = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>
                    Updating {total} {total === 1 ? 'mod' : 'mods'}…
                </span>
            </span>,
            { icon: <span aria-hidden /> },
        );
        let succeeded = 0;
        let failed = 0;
        try {
            for (const row of updatable) {
                if (!row.update || !row.projectId) continue;
                // Sequential keeps server-side pulls predictable. Each install is
                // silent so we can show a single aggregate toast instead of N.
                const ok = await install(row.projectId, row.name, {
                    version: row.update,
                    iconUrl: row.iconUrl,
                    autoReplace: true,
                    silent: true,
                    replaceFiles: projectFilenames(row.projectId),
                });
                if (ok) succeeded += 1;
                else failed += 1;
            }
            await refresh();
            if (failed === 0) {
                toast.success(
                    `Updated ${succeeded} ${succeeded === 1 ? 'mod' : 'mods'}. Restart the server to apply updates.`,
                    { id: toastId },
                );
            } else {
                toast.error(
                    `Updated ${succeeded}, ${failed} failed.${succeeded > 0 ? ' Restart the server to apply updates.' : ''}`,
                    { id: toastId },
                );
            }
        } finally {
            setBulkUpdating(false);
        }
    }, [updatable, install, refresh, projectFilenames]);

    if (loading) {
        return (
            <div className='flex flex-col items-center justify-center py-16 gap-3'>
                <Spinner />
                <p className='text-xs text-zinc-500'>Scanning installed jars…</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className='py-12 px-4 text-center'>
                <p className='text-sm text-red-400'>{error}</p>
                <button
                    type='button'
                    onClick={() => void refresh()}
                    className='mt-3 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                >
                    Try again
                </button>
            </div>
        );
    }

    if (rows.length === 0) {
        return (
            <TableEmptyStateContent
                icon={<Box width={22} height={22} className='text-zinc-400' fill='currentColor' />}
                title='No plugins installed'
                description='Install something from the Browse tab and it will show up here.'
            />
        );
    }

    const itemNoun = loaderType === 'plugin' ? 'plugins' : 'mods';

    return (
        <>
            {confirmAllOpen && (
                <Modal
                    visible={confirmAllOpen}
                    onDismissed={() => setConfirmAllOpen(false)}
                    title={`Update all ${updatable.length} ${itemNoun}?`}
                >
                    <div className='w-full space-y-4'>
                        <p className='text-sm text-zinc-300'>
                            {`Updating multiple ${itemNoun} at once can introduce breaking changes — a newer version may alter or remove functionality your server depends on. It's safer to update one at a time and test in between before relying on it.`}
                        </p>
                        <div className='flex justify-end gap-3 pb-6 pt-2'>
                            <ActionButton variant='secondary' onClick={() => setConfirmAllOpen(false)}>
                                Cancel
                            </ActionButton>
                            <ActionButton
                                variant='primary'
                                onClick={() => {
                                    setConfirmAllOpen(false);
                                    void handleUpdateAll();
                                }}
                            >
                                Update all
                            </ActionButton>
                        </div>
                    </div>
                </Modal>
            )}
            <div className='flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#ffffff08] bg-[#ffffff03]'>
                <span className='text-xs text-zinc-400'>
                    {rows.length} installed
                    {updatable.length > 0 && (
                        <span className='ml-3 text-amber-300'>
                            <span className='mr-3 text-zinc-600'>·</span>
                            {updatable.length} update{updatable.length === 1 ? '' : 's'} available
                        </span>
                    )}
                </span>
                {updatable.length > 0 && (
                    <button
                        type='button'
                        onClick={() => setConfirmAllOpen(true)}
                        disabled={bulkUpdating}
                        className='inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#ffffff15] text-sm font-medium text-zinc-200 bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'
                    >
                        {bulkUpdating ? 'Updating all…' : 'Update all'}
                    </button>
                )}
            </div>
            <div className='divide-y divide-[#ffffff08]'>
                {rows.map((row) => (
                    <InstalledModRow
                        key={row.path}
                        row={row}
                        updating={bulkUpdating || (!!row.projectId && !!installing[row.projectId])}
                        onUpdate={(r) => void handleUpdate(r)}
                    />
                ))}
            </div>
        </>
    );
};

export default InstalledList;

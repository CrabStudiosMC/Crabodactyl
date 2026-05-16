import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';

import http, { httpErrorToHuman } from '@/api/http';
import deleteFiles from '@/api/server/files/deleteFiles';
import loadDirectory from '@/api/server/files/loadDirectory';
import { getGlobalDaemonType } from '@/api/server/getServer';

import { ServerContext } from '@/state/server';

import { useGlobalStateContext } from './config';
import { getAvailableLoaders, getLoaderType } from './eggfeatures';

const filenameStem = (name: string): string => {
    const base = name.replace(/\.jar$/i, '');
    const match = base.match(/^(.+?)[-_]?\d/);
    return (match ? match[1] : base).toLowerCase().replace(/[-_]+$/, '');
};

interface ModrinthFile {
    url: string;
    filename: string;
    primary: boolean;
    size?: number;
}

interface ModrinthVersion {
    id: string;
    name: string;
    version_number: string;
    version_type: 'release' | 'beta' | 'alpha';
    loaders: string[];
    game_versions: string[];
    date_published: string;
    files: ModrinthFile[];
}

const MC_VERSION_HINT_KEYS = ['MINECRAFT_VERSION', 'MC_VERSION', 'VERSION', 'PAPER_VERSION', 'GAME_VERSION'];

export const useInstallMod = () => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const eggFeatures = ServerContext.useStoreState((s) => s.server.data?.eggFeatures || []);
    const variables = ServerContext.useStoreState((s) => s.server.data?.variables || []);
    const daemonType = getGlobalDaemonType();
    const { selectedLoaders, selectedVersions, gameVersions } = useGlobalStateContext();

    const autoLoaders = useMemo(() => getAvailableLoaders(eggFeatures), [eggFeatures]);
    const loaderType = useMemo(() => getLoaderType(eggFeatures), [eggFeatures]);

    const autoVersion = useMemo(() => {
        let rawValue: string | null = null;
        for (const key of MC_VERSION_HINT_KEYS) {
            const match = variables.find((v: any) => v.envVariable === key || v.name === key);
            if (match) {
                rawValue = (match.serverValue ?? match.defaultValue ?? '').toString().trim();
                break;
            }
        }
        if (rawValue == null) return null;

        if (/^\d+\.\d+(\.\d+)?$/.test(rawValue)) return rawValue;

        const lower = rawValue.toLowerCase();
        if (lower === '' || lower === 'latest' || lower === 'current' || lower === 'auto' || lower === 'recommended') {
            const newest = gameVersions.find((v) => v.type === 'release');
            return newest ? newest.id : null;
        }

        return null;
    }, [variables, gameVersions]);

    const [installing, setInstalling] = useState<Record<string, boolean>>({});

    const install = useCallback(
        async (
            modId: string,
            modTitle: string,
            opts?: {
                version?: ModrinthVersion;
                confirmReplace?: (existing: string[]) => Promise<boolean>;
            },
        ) => {
            if (installing[modId]) return;

            const toastId = toast.loading(
                <span className='flex items-center gap-2'>
                    <span
                        aria-hidden
                        className='w-4 h-4 shrink-0 rounded-full border-2 border-white/20 border-t-white animate-spin'
                    />
                    <span>Installing {modTitle}…</span>
                </span>,
                { icon: <span aria-hidden /> },
            );

            setInstalling((m) => ({ ...m, [modId]: true }));

            try {
                let picked: ModrinthVersion | undefined = opts?.version;

                if (!picked) {
                    const loaders = selectedLoaders.length > 0 ? selectedLoaders : autoLoaders;
                    const versions =
                        selectedVersions.length > 0 ? selectedVersions : autoVersion ? [autoVersion] : [];

                    const all: ModrinthVersion[] = await (
                        await import('./config')
                    ).ModrinthService.fetchProjectVersions(modId, {
                        loaders: loaders.length ? loaders : undefined,
                        gameVersions: versions.length ? versions : undefined,
                    });

                    if (!all || all.length === 0) {
                        throw new Error(
                            loaders.length === 0 && versions.length === 0
                                ? 'No versions available for this mod'
                                : `No version found for ${loaders.join('/') || 'this loader'}${versions.length ? ` on ${versions.join('/')}` : ''}`,
                        );
                    }
                    picked = all[0];
                }

                const file = picked.files.find((f) => f.primary) || picked.files[0];
                if (!file) throw new Error('Version has no downloadable file');

                const directory = loaderType === 'plugin' ? '/plugins' : '/mods';

                // Find existing .jars with the same stem so we don't end up with
                // two versions of the same mod side-by-side after install.
                let conflicts: string[] = [];
                try {
                    const existing = await loadDirectory(uuid, directory);
                    const newStem = filenameStem(file.filename);
                    conflicts = existing
                        .filter(
                            (f) =>
                                f.isFile &&
                                f.name.toLowerCase().endsWith('.jar') &&
                                f.name !== file.filename &&
                                filenameStem(f.name) === newStem,
                        )
                        .map((f) => f.name);
                } catch {
                    // If listing fails (e.g., directory doesn't exist), just proceed.
                }

                if (conflicts.length > 0) {
                    if (!opts?.confirmReplace) {
                        // No confirmation handler — abort to avoid silent dup install.
                        throw new Error(
                            `An older version of this mod may already be installed (${conflicts.join(', ')}). Open the version picker to replace.`,
                        );
                    }
                    toast.dismiss(toastId);
                    const ok = await opts.confirmReplace(conflicts);
                    if (!ok) {
                        setInstalling((m) => {
                            const next = { ...m };
                            delete next[modId];
                            return next;
                        });
                        return;
                    }
                    // Re-emit the loading toast for the install proper.
                    toast.loading(
                        <span className='flex items-center gap-2'>
                            <span
                                aria-hidden
                                className='w-4 h-4 shrink-0 rounded-full border-2 border-white/20 border-t-white animate-spin'
                            />
                            <span>Installing {modTitle}…</span>
                        </span>,
                        { id: toastId, icon: <span aria-hidden /> },
                    );
                    await deleteFiles(uuid, directory, conflicts);
                }

                await http.post(`/api/client/servers/${daemonType}/${uuid}/files/pull`, {
                    url: file.url,
                    directory,
                    filename: file.filename,
                    foreground: false,
                });

                const replacedNote = conflicts.length > 0 ? ` (replaced ${conflicts.length})` : '';
                toast.success(
                    `Installed ${modTitle} ${picked.version_number} to ${directory}${replacedNote}`,
                    { id: toastId },
                );
            } catch (error: any) {
                const msg = error?.message || httpErrorToHuman(error) || 'Install failed';
                toast.error(msg, { id: toastId });
            } finally {
                setInstalling((m) => {
                    const next = { ...m };
                    delete next[modId];
                    return next;
                });
            }
        },
        [uuid, daemonType, autoLoaders, autoVersion, loaderType, selectedLoaders, selectedVersions, installing],
    );

    return { install, installing, autoVersion, autoLoaders, loaderType };
};

export type { ModrinthVersion };

import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';

import Spinner from '@/components/elements/Spinner';

import { httpErrorToHuman } from '@/api/http';

import { ServerContext } from '@/state/server';

import { useGlobalStateContext } from './config';
import { getAvailableLoaders, getLoaderType } from './eggfeatures';
import { readReconciledManifest, upsertEntry, writeManifest } from './pluginManifest';
import { installModFile } from './pluginUpdates';

interface ModrinthFile {
    url: string;
    filename: string;
    primary: boolean;
    size?: number;
    hashes?: {
        sha1?: string;
        sha512?: string;
    };
}

interface ModrinthVersion {
    id: string;
    project_id: string;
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
                iconUrl?: string | null;
                autoReplace?: boolean;
                silent?: boolean;
                /**
                 * Explicit list of existing filenames being replaced
                 * (used by updates, which know the old files by Modrinth project
                 * id — reliable even when the filename scheme changes between
                 * versions). When omitted, falls back to a filename-stem guess.
                 */
                replaceFiles?: string[];
            },
        ): Promise<boolean> => {
            if (installing[modId]) return false;

            const silent = opts?.silent ?? false;
            const toastId = silent
                ? undefined
                : toast.loading(
                      <span className='flex items-center gap-2'>
                          <Spinner size='small' />
                          <span>Installing {modTitle}…</span>
                      </span>,
                      { icon: <span aria-hidden /> },
                  );

            setInstalling((m) => ({ ...m, [modId]: true }));

            try {
                let picked: ModrinthVersion | undefined = opts?.version;

                if (!picked) {
                    const loaders = selectedLoaders.length > 0 ? selectedLoaders : autoLoaders;
                    const versions = selectedVersions.length > 0 ? selectedVersions : autoVersion ? [autoVersion] : [];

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

                if (!picked) throw new Error('No version selected to install');

                const file = picked.files.find((f) => f.primary) || picked.files[0];
                if (!file) throw new Error('Version has no downloadable file');

                const directory = loaderType === 'plugin' ? '/plugins' : '/mods';

                const target = await installModFile({
                    uuid,
                    directory,
                    eggFeatures,
                    file,
                    replaceFiles: opts?.replaceFiles,
                    autoReplace: opts?.autoReplace,
                    confirmReplace: opts?.confirmReplace
                        ? async (conflicts) => {
                              if (toastId !== undefined) toast.dismiss(toastId);
                              const confirmed = await opts.confirmReplace!(conflicts);
                              if (confirmed && toastId !== undefined) {
                                  toast.loading(`Installing ${modTitle}…`, { id: toastId });
                              }
                              return confirmed;
                          }
                        : undefined,
                });
                if (!target) return false;

                // Record the install in the manifest. The Modrinth file already
                // carries its sha1, so no hashing is needed here. size/mtime are
                // left null and filled in later by the Installed view's reconcile
                // from the real on-disk listing. Failures here must not surface as
                // an install error — the file was pulled successfully.
                try {
                    const sha1 = picked.files.find((f) => f.primary)?.hashes?.sha1 ?? file.hashes?.sha1 ?? null;
                    if (sha1) {
                        const preferredLoaders = selectedLoaders.length > 0 ? selectedLoaders : autoLoaders;
                        const loader =
                            picked.loaders.find((l) => preferredLoaders.includes(l)) ?? picked.loaders[0] ?? null;
                        const gameVersion =
                            (autoVersion && picked.game_versions.includes(autoVersion) ? autoVersion : null) ??
                            picked.game_versions[0] ??
                            null;

                        const manifest = await readReconciledManifest(uuid);
                        const next = upsertEntry(manifest, {
                            projectId: modId,
                            versionId: picked.id,
                            filename: target.filename,
                            directory: target.directory,
                            pendingUpdate: target.pendingUpdate,
                            sha1,
                            size: file.size ?? null,
                            mtime: null,
                            loader,
                            gameVersion,
                            name: modTitle,
                            iconUrl: opts?.iconUrl ?? null,
                            installedAt: new Date().toISOString(),
                        });
                        await writeManifest(uuid, next);
                    }
                } catch (manifestError) {
                    console.error('Failed to update plugin manifest:', manifestError);
                }

                if (!silent) {
                    const replacedNote = target.replaced > 0 ? ` (replaced ${target.replaced})` : '';
                    toast.success(
                        target.pendingUpdate
                            ? `Queued ${modTitle} ${picked.version_number}. Restart the server to apply the update.`
                            : `Installed ${modTitle} ${picked.version_number} to ${target.directory}${replacedNote}`,
                        { id: toastId },
                    );
                }
                return true;
            } catch (error: any) {
                if (silent) {
                    console.error(`Failed to install ${modTitle}:`, error);
                } else {
                    const msg = error?.message || httpErrorToHuman(error) || 'Install failed';
                    toast.error(msg, { id: toastId });
                }
                return false;
            } finally {
                setInstalling((m) => {
                    const next = { ...m };
                    delete next[modId];
                    return next;
                });
            }
        },
        [uuid, eggFeatures, autoLoaders, autoVersion, loaderType, selectedLoaders, selectedVersions, installing],
    );

    return { install, installing, autoVersion, autoLoaders, loaderType };
};

export type { ModrinthVersion };

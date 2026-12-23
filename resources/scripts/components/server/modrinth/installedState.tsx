import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { ServerContext } from '@/state/server';

import { ModrinthService } from './config';
import { readReconciledManifest } from './pluginManifest';
import { ModrinthVersion, useInstallMod } from './useInstallMod';

/**
 * Install state for a single Modrinth project, derived from the manifest
 * (`.crab/versions.json`) rather than a disk scan — cheap enough to run every
 * time the Browse tab mounts. The manifest is written on every install and
 * reconciled against the real files whenever the Installed tab loads, so it
 * may briefly miss jars added by hand; those simply show as not installed
 * until the next reconcile.
 */
export interface InstalledProject {
    /** Version ids currently tracked for this project (usually one). */
    versionIds: string[];
    /**
     * Every tracked filename for the project — passed to update installs so
     * all old copies are replaced even when the filename scheme changes.
     */
    filenames: string[];
    /** Newer version to offer, when the update check found one. */
    update: ModrinthVersion | null;
    /** A staged update is waiting for the next server start. */
    pendingUpdate: boolean;
}

interface InstalledStateContextType {
    /** Keyed by Modrinth project id. Empty until the first manifest read lands. */
    installed: Record<string, InstalledProject>;
    /** Re-reads the manifest and re-runs the update check. */
    refresh: () => Promise<void>;
}

const InstalledStateContext = createContext<InstalledStateContextType | null>(null);

export const useInstalledState = () => {
    const context = useContext(InstalledStateContext);
    if (!context) {
        throw new Error('useInstalledState must be used within an InstalledStateProvider');
    }
    return context;
};

export const InstalledStateProvider = ({ children }: { children: ReactNode }) => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const { autoLoaders, autoVersion } = useInstallMod();
    const [installed, setInstalled] = useState<Record<string, InstalledProject>>({});

    const refresh = useCallback(async () => {
        try {
            const manifest = await readReconciledManifest(uuid);

            const byProject: Record<string, InstalledProject> = {};
            const shaToEntry: Record<string, { projectId: string; versionId: string }> = {};
            for (const entry of manifest.mods) {
                if (!entry.projectId) continue;
                const project = (byProject[entry.projectId] ??= {
                    versionIds: [],
                    filenames: [],
                    update: null,
                    pendingUpdate: false,
                });
                project.versionIds.push(entry.versionId);
                if (!project.filenames.includes(entry.filename)) project.filenames.push(entry.filename);
                project.pendingUpdate ||= !!entry.pendingUpdate;
                if (entry.sha1) {
                    shaToEntry[entry.sha1] = { projectId: entry.projectId, versionId: entry.versionId };
                }
            }

            // Same batched /version_files/update call the Installed tab uses.
            // Without a resolved loader + game version the results would be
            // meaningless, so skip the check and show plain installed states.
            const hashes = Object.keys(shaToEntry);
            if (hashes.length > 0 && autoLoaders.length > 0 && autoVersion) {
                try {
                    const updates = await ModrinthService.checkUpdates(hashes, autoLoaders, [autoVersion]);
                    for (const [sha1, latest] of Object.entries(updates)) {
                        const ref = shaToEntry[sha1];
                        if (!ref) continue;
                        const project = byProject[ref.projectId];
                        // Only an update if the latest version isn't already on disk.
                        if (project && !project.pendingUpdate && !project.versionIds.includes(latest.id)) {
                            project.update = latest;
                        }
                    }
                } catch (error) {
                    // A failed update check downgrades gracefully to installed-only states.
                    console.error('Browse update check failed:', error);
                }
            }

            setInstalled(byProject);
        } catch (error) {
            console.error('Failed to load installed plugin state:', error);
        }
    }, [uuid, autoLoaders, autoVersion]);

    // Runs on mount and again when the server's loader/game version resolve
    // (they load async, and the update check needs them).
    useEffect(() => {
        void refresh();
    }, [refresh]);

    const value = useMemo(() => ({ installed, refresh }), [installed, refresh]);

    return <InstalledStateContext.Provider value={value}>{children}</InstalledStateContext.Provider>;
};

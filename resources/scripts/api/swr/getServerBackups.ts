// Modified by Crabodactyl.
import { createContext, useContext } from 'react';
import useSWR from 'swr';

import type { PaginatedResult } from '@/api/http';
import http, { getPaginationSet } from '@/api/http';
import type { ServerBackup } from '@/api/server/types';
import { rawDataToServerBackup } from '@/api/transformers';

import { ServerContext } from '@/state/server';

interface ctx {
    page: number;
    setPage: (value: number | ((s: number) => number)) => void;
}

export const Context = createContext<ctx>({ page: 1, setPage: () => 1 });

type BackupResponse = PaginatedResult<ServerBackup> & {
    backupCount: number;
    storage: {
        used_mb: number;
        repository_usage_mb: number;
        rustic_backup_sum_mb: number;
        overhead_mb: number | null;
        overhead_percent: number | null;
        needs_pruning: boolean;
        prune_state: 'clean' | 'recommended' | 'unknown';
        follow_up_prune_due_at: string | null;
        has_repository: boolean;
        limit_mb: number | null;
        has_limit: boolean;
        usage_percentage: number | null;
        available_mb: number | null;
        is_over_limit: boolean;
    };
    limits: {
        count_limit: number | null;
        has_count_limit: boolean;
        storage_limit_mb: number | null;
        has_storage_limit: boolean;
    };
};

export default () => {
    const { page } = useContext(Context);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);

    return useSWR<BackupResponse>(
        ['server:backups', uuid, page],
        async () => {
            const { data } = await http.get(`/api/client/servers/elytra/${uuid}/backups`, { params: { page } });

            return {
                items: (data.data || []).map(rawDataToServerBackup),
                pagination: getPaginationSet(data.meta.pagination),
                backupCount: data.meta.backup_count,
                storage: data.meta.storage,
                limits: data.meta.limits,
            };
        },
        {
            revalidateOnFocus: false,
            revalidateOnReconnect: true,
        },
    );
};

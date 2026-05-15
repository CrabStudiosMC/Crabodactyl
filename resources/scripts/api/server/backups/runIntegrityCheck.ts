import http from '@/api/http';
import { getGlobalDaemonType } from '@/api/server/getServer';

export type IntegrityCheckMode = 'index' | 'subset-5' | 'full';

export interface IntegrityCheckResult {
    status: 'ok' | 'error';
    mode: string;
    checked_at: string;
    error?: string;
}

export default async (uuid: string, mode: IntegrityCheckMode = 'index'): Promise<IntegrityCheckResult> => {
    const daemonType = getGlobalDaemonType();
    const { data } = await http.post<IntegrityCheckResult>(
        `/api/client/servers/${daemonType}/${uuid}/backups/integrity-check`,
        { mode },
        // Rustic check runs synchronously on the daemon and can take ~20s+
        // even for the fast `index` mode on a cold cache; subset/full modes
        // can take much longer. Override the global 20s axios default.
        { timeout: 5 * 60 * 1000 },
    );
    return data;
};

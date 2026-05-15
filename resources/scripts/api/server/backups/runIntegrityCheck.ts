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
    );
    return data;
};

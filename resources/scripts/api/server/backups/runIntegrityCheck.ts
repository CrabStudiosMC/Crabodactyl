import http from '@/api/http';

export type IntegrityCheckMode = 'index' | 'subset-5' | 'full';
export type IntegrityCheckJobStatus = 'pending' | 'submitted' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface IntegrityCheckResult {
    integrity_status: 'ok' | 'error';
    mode: IntegrityCheckMode;
    checked_at: string;
    error: string | null;
    repositories_checked: number;
}

export interface IntegrityCheckJobData {
    operation: 'integrity';
    mode: IntegrityCheckMode;
    result?: IntegrityCheckResult | null;
    // Accepted for compatibility with a daemon/panel event payload flattened
    // directly into data rather than nested under result.
    status?: 'ok' | 'error';
    integrity_status?: 'ok' | 'error';
    checked_at?: string | null;
    error?: string | null;
}

export interface IntegrityCheckJob {
    job_id: string;
    elytra_job_id?: string | null;
    type?: 'backup_integrity';
    job_type?: 'backup_integrity';
    status: IntegrityCheckJobStatus;
    progress?: number;
    message?: string | null;
    error?: string | null;
    created_at?: string | null;
    submitted_at?: string | null;
    completed_at?: string | null;
    data: IntegrityCheckJobData;
}

export const getActiveIntegrityChecks = async (uuid: string): Promise<IntegrityCheckJob[]> => {
    const { data } = await http.get<{ data: IntegrityCheckJob[] }>(`/api/client/servers/elytra/${uuid}/jobs`, {
        params: { active: true, type: 'backup_integrity' },
    });

    return Array.isArray(data.data) ? data.data : [];
};

export default async (uuid: string, mode: IntegrityCheckMode = 'index'): Promise<IntegrityCheckJob> => {
    const { data } = await http.post<IntegrityCheckJob>(`/api/client/servers/elytra/${uuid}/backups/integrity-check`, {
        mode,
    });

    return data;
};

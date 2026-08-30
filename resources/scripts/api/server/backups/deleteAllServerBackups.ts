// Modified by Crabodactyl.
import http from '@/api/http';

export interface DeleteAllBackupsJob {
    job_id: string;
    elytra_job_id?: string | null;
    type?: 'backup_delete_all';
    status: 'pending' | 'submitted' | 'running' | 'completed' | 'failed' | 'cancelled';
    message?: string | null;
    error?: string | null;
    created_at?: string | null;
    submitted_at?: string | null;
    completed_at?: string | null;
    data?: {
        operation?: 'delete_all';
    };
}

export const getActiveDeleteAllBackupsJobs = async (uuid: string): Promise<DeleteAllBackupsJob[]> => {
    const { data } = await http.get<{ data: DeleteAllBackupsJob[] }>(`/api/client/servers/elytra/${uuid}/jobs`, {
        params: { active: true, type: 'backup_delete_all' },
    });

    return Array.isArray(data.data) ? data.data : [];
};

export const getDeleteAllBackupsJob = async (uuid: string, jobId: string): Promise<DeleteAllBackupsJob> => {
    const { data } = await http.get<{ attributes: DeleteAllBackupsJob }>(
        `/api/client/servers/elytra/${uuid}/jobs/${jobId}`,
    );

    return data.attributes;
};

export default async (
    uuid: string,
    password: string,
    twoFactor: boolean,
    totpCode: string,
): Promise<DeleteAllBackupsJob> => {
    const { data } = await http.delete<DeleteAllBackupsJob>(`/api/client/servers/elytra/${uuid}/backups/delete-all`, {
        data: {
            password,
            ...(twoFactor ? { totp_code: totpCode } : {}),
        },
    });

    return data;
};

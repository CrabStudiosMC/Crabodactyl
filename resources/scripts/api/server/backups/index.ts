// Modified by Crabodactyl.
import http from '@/api/http';

interface RestoreBackupResponse {
    job_id: string;
    status: string;
    message: string;
}

export const restoreServerBackup = async (
    uuid: string,
    backup: string,
): Promise<{ jobId: string; status: string; message: string }> => {
    const response = await http.post<RestoreBackupResponse>(
        `/api/client/servers/elytra/${uuid}/backups/${backup}/restore`,
        {
            truncate_directory: true,
        },
    );

    return {
        jobId: response.data.job_id,
        status: response.data.status,
        message: response.data.message,
    };
};

export { default as createServerBackup } from './createServerBackup';
export { default as deleteServerBackup } from './deleteServerBackup';
export { default as getServerBackupDownloadUrl } from './getServerBackupDownloadUrl';
export { default as getServerBackupStreamDownloadUrl } from './getServerBackupStreamDownloadUrl';
export { default as renameServerBackup } from './renameServerBackup';
export { default as retryBackup } from './retryBackup';
export type { BackupJobStatus } from './getBackupStatus';

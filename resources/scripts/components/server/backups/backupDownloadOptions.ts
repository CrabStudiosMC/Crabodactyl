export interface BackupDownloadEligibility {
    isSuccessful?: boolean;
    isRustic: boolean;
}

export const canDownloadBackupFiles = (backup: BackupDownloadEligibility): boolean =>
    backup.isSuccessful === true && backup.isRustic;

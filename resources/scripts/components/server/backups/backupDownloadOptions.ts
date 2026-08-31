export interface BackupDownloadEligibility {
    isSuccessful?: boolean;
    isRustic: boolean;
}

export const canUseExperimentalBackupStream = (backup: BackupDownloadEligibility): boolean =>
    backup.isSuccessful === true && backup.isRustic;

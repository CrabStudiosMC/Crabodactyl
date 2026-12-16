import { describe, expect, it } from 'bun:test';

import { canDownloadBackupFiles } from './backupDownloadOptions';

describe('selective backup download eligibility', () => {
    it('allows successful Rustic backups', () => {
        expect(canDownloadBackupFiles({ isSuccessful: true, isRustic: true })).toBe(true);
    });

    it('rejects failed, incomplete, and non-Rustic backups', () => {
        expect(canDownloadBackupFiles({ isSuccessful: false, isRustic: true })).toBe(false);
        expect(canDownloadBackupFiles({ isSuccessful: undefined, isRustic: true })).toBe(false);
        expect(canDownloadBackupFiles({ isSuccessful: true, isRustic: false })).toBe(false);
    });
});

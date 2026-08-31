import { describe, expect, it } from 'bun:test';

import { canUseExperimentalBackupStream } from './backupDownloadOptions';

describe('experimental backup stream eligibility', () => {
    it('allows successful Rustic backups', () => {
        expect(canUseExperimentalBackupStream({ isSuccessful: true, isRustic: true })).toBe(true);
    });

    it('rejects failed, incomplete, and non-Rustic backups', () => {
        expect(canUseExperimentalBackupStream({ isSuccessful: false, isRustic: true })).toBe(false);
        expect(canUseExperimentalBackupStream({ isSuccessful: undefined, isRustic: true })).toBe(false);
        expect(canUseExperimentalBackupStream({ isSuccessful: true, isRustic: false })).toBe(false);
    });
});

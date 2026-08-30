import { describe, expect, it } from 'bun:test';

import {
    deriveAuthoritativeIntegrityResult,
    explicitIntegrityResult,
    integrityModeLabel,
    integrityModePresentation,
    isActiveIntegrityStatus,
    parseIntegrityJobUpdate,
} from '@/components/server/backups/backupIntegrityState';

describe('@/components/server/backups/backupIntegrityState.ts', function () {
    it('normalizes an active integrity job returned by the jobs endpoint', function () {
        expect(
            parseIntegrityJobUpdate({
                job_id: 'panel-job',
                type: 'backup_integrity',
                status: 'submitted',
                progress: 12,
                message: 'Waiting for Elytra',
                data: { operation: 'integrity', mode: 'subset-5' },
            }),
        ).toEqual({
            jobId: 'panel-job',
            mode: 'subset-5',
            status: 'submitted',
            progress: 12,
            message: 'Waiting for Elytra',
            error: null,
            integrityStatus: null,
            checkedAt: null,
        });
    });

    it('normalizes a terminal backup.status websocket event', function () {
        expect(
            parseIntegrityJobUpdate(
                JSON.stringify({
                    operation: 'integrity',
                    job_type: 'backup_integrity',
                    job_id: 'daemon-job',
                    request_id: 'panel-job',
                    mode: 'index',
                    status: 'completed',
                    progress: 100,
                    integrity_status: 'ok',
                    integrity_error: 'repository detail',
                    checked_at: '2026-08-30T01:23:45Z',
                }),
            ),
        ).toMatchObject({
            jobId: 'panel-job',
            mode: 'index',
            status: 'completed',
            progress: 100,
            integrityStatus: 'ok',
            error: 'repository detail',
            checkedAt: '2026-08-30T01:23:45Z',
        });
    });

    it('reads a fast terminal submission result nested in formatted job data', function () {
        expect(
            parseIntegrityJobUpdate({
                job_id: 'panel-job',
                status: 'completed',
                data: {
                    operation: 'integrity',
                    mode: 'index',
                    result: {
                        integrity_status: 'ok',
                        mode: 'index',
                        checked_at: '2026-08-30T01:23:45Z',
                        error: null,
                        repositories_checked: 1,
                    },
                },
            }),
        ).toMatchObject({
            status: 'completed',
            integrityStatus: 'ok',
            checkedAt: '2026-08-30T01:23:45Z',
        });
    });

    it('defines an explicit confirmation warning for the full data-check action', function () {
        const update = parseIntegrityJobUpdate({
            job_type: 'backup_integrity',
            status: 'running',
            data: { operation: 'integrity', mode: 'full' },
        });

        expect(update?.mode).toBe('full');
        expect(integrityModeLabel('full')).toBe('Full data check');
        expect(integrityModePresentation('full')).toMatchObject({
            description: 'Reads 100% of repository data · can take hours',
            requiresConfirmation: true,
        });
        expect(integrityModePresentation('full').confirmationWarning).toContain('entire repository');
        expect(integrityModePresentation('full').confirmationWarning).toContain('configured integrity-check timeout');
        expect(integrityModePresentation('index').requiresConfirmation).toBe(false);
        expect(integrityModePresentation('subset-5').requiresConfirmation).toBe(false);
    });

    it('ignores malformed and unrelated backup events', function () {
        expect(parseIntegrityJobUpdate('{')).toBeNull();
        expect(parseIntegrityJobUpdate({ operation: 'create', mode: 'index', status: 'running' })).toBeNull();
        expect(parseIntegrityJobUpdate({ operation: 'integrity', mode: 'everything', status: 'running' })).toBeNull();
    });

    it('only treats non-terminal lifecycle states as active', function () {
        expect(isActiveIntegrityStatus('pending')).toBe(true);
        expect(isActiveIntegrityStatus('submitted')).toBe(true);
        expect(isActiveIntegrityStatus('running')).toBe(true);
        expect(isActiveIntegrityStatus('completed')).toBe(false);
        expect(isActiveIntegrityStatus('failed')).toBe(false);
        expect(isActiveIntegrityStatus('cancelled')).toBe(false);
    });

    it('uses a newer full success to clear an older quick-check failure', function () {
        expect(
            deriveAuthoritativeIntegrityResult({
                index: {
                    status: 'error',
                    checkedAt: '2026-08-30T01:00:00Z',
                    error: 'index failed',
                },
                full: {
                    status: 'ok',
                    checkedAt: '2026-08-30T02:00:00Z',
                    error: null,
                },
            }),
        ).toMatchObject({ mode: 'full', status: 'ok' });
    });

    it('keeps the strongest unresolved failure when newer weaker checks complete', function () {
        expect(
            deriveAuthoritativeIntegrityResult({
                full: {
                    status: 'error',
                    checkedAt: '2026-08-30T01:00:00Z',
                    error: 'full check found corruption',
                },
                index: {
                    status: 'error',
                    checkedAt: '2026-08-30T02:00:00Z',
                    error: 'index also failed',
                },
                'subset-5': {
                    status: 'ok',
                    checkedAt: '2026-08-30T03:00:00Z',
                    error: null,
                },
            }),
        ).toMatchObject({
            mode: 'full',
            status: 'error',
            checkedAt: '2026-08-30T01:00:00Z',
            error: 'full check found corruption',
        });
    });

    it('does not turn an operational job failure into repository corruption', function () {
        const update = parseIntegrityJobUpdate({
            job_type: 'backup_integrity',
            operation: 'integrity',
            job_id: 'panel-job',
            mode: 'full',
            status: 'failed',
            error: 'timed out while waiting for repository capacity',
        });

        expect(update).not.toBeNull();
        expect(update?.integrityStatus).toBeNull();
        expect(explicitIntegrityResult(update!)).toBeNull();
        expect(deriveAuthoritativeIntegrityResult({})).toBeNull();
    });
});

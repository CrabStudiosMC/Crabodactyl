import { describe, expect, it } from 'bun:test';

import {
    DELETE_ALL_CONFIRMATION_PHRASE,
    deleteAllIdentityFromJob,
    deleteAllUpdateMatchesJob,
    isDeleteAllConfirmationValid,
    parseDeleteAllJobUpdate,
} from './deleteAllState';

describe('delete-all job state', () => {
    it('requires the destructive confirmation phrase exactly', () => {
        expect(isDeleteAllConfirmationValid(DELETE_ALL_CONFIRMATION_PHRASE)).toBe(true);
        expect(isDeleteAllConfirmationValid(` ${DELETE_ALL_CONFIRMATION_PHRASE}`)).toBe(false);
        expect(isDeleteAllConfirmationValid(DELETE_ALL_CONFIRMATION_PHRASE.toLowerCase())).toBe(false);
    });

    it('normalizes an Elytra websocket update using the stable panel request ID', () => {
        expect(
            parseDeleteAllJobUpdate({
                operation: 'delete_all',
                request_id: 'panel-job',
                job_id: 'daemon-job',
                status: 'running',
                message: 'Purging repository',
            }),
        ).toEqual({
            panelJobId: 'panel-job',
            elytraJobId: 'daemon-job',
            status: 'running',
            message: 'Purging repository',
            error: null,
        });
    });

    it('normalizes a panel-originated terminal update', () => {
        expect(
            parseDeleteAllJobUpdate({
                job_type: 'backup_delete_all',
                job_id: 'panel-job',
                elytra_job_id: 'daemon-job',
                status: 'completed',
            }),
        ).toMatchObject({
            panelJobId: 'panel-job',
            elytraJobId: 'daemon-job',
            status: 'completed',
        });
    });

    it('rejects unrelated backup events and unknown statuses', () => {
        expect(parseDeleteAllJobUpdate({ operation: 'prune', status: 'completed' })).toBeNull();
        expect(parseDeleteAllJobUpdate({ operation: 'delete_all', status: 'mystery' })).toBeNull();
        expect(parseDeleteAllJobUpdate('{broken')).toBeNull();
    });

    it('does not let a stale terminal event complete a newer tracked job', () => {
        const tracked = deleteAllIdentityFromJob({
            job_id: 'new-panel-job',
            elytra_job_id: 'new-daemon-job',
            status: 'running',
        });
        const stale = parseDeleteAllJobUpdate({
            operation: 'delete_all',
            request_id: 'old-panel-job',
            job_id: 'old-daemon-job',
            status: 'completed',
        });

        expect(stale).not.toBeNull();
        expect(deleteAllUpdateMatchesJob(stale!, tracked)).toBe(false);
    });
});

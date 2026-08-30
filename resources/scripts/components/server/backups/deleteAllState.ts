import { DeleteAllBackupsJob } from '@/api/server/backups/deleteAllServerBackups';

export type DeleteAllJobStatus = 'pending' | 'submitted' | 'running' | 'completed' | 'failed' | 'cancelled';
export const DELETE_ALL_CONFIRMATION_PHRASE = 'DELETE BACKUP REPOSITORY';

export const isDeleteAllConfirmationValid = (value: string): boolean => value === DELETE_ALL_CONFIRMATION_PHRASE;

export interface DeleteAllJobIdentity {
    panelJobId: string | null;
    elytraJobId: string | null;
}

export interface DeleteAllJobUpdate extends DeleteAllJobIdentity {
    status: DeleteAllJobStatus;
    message: string | null;
    error: string | null;
}

const statuses = new Set<DeleteAllJobStatus>(['pending', 'submitted', 'running', 'completed', 'failed', 'cancelled']);

const stringOrNull = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() !== '' ? value : null;

export const deleteAllIdentityFromJob = (job: DeleteAllBackupsJob): DeleteAllJobIdentity => ({
    panelJobId: stringOrNull(job.job_id),
    elytraJobId: stringOrNull(job.elytra_job_id),
});

export const parseDeleteAllJobUpdate = (raw: unknown): DeleteAllJobUpdate | null => {
    let payload: Record<string, unknown>;
    try {
        payload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>;
    } catch {
        return null;
    }

    if (!payload || (payload.operation !== 'delete_all' && payload.job_type !== 'backup_delete_all')) {
        return null;
    }
    if (!statuses.has(payload.status as DeleteAllJobStatus)) {
        return null;
    }

    const requestId = stringOrNull(payload.request_id);
    const panelEvent = payload.job_type === 'backup_delete_all' && requestId === null;

    return {
        panelJobId: requestId ?? (panelEvent ? stringOrNull(payload.job_id) : null),
        elytraJobId: stringOrNull(payload.elytra_job_id) ?? (requestId !== null ? stringOrNull(payload.job_id) : null),
        status: payload.status as DeleteAllJobStatus,
        message: stringOrNull(payload.message),
        error: stringOrNull(payload.error) ?? stringOrNull(payload.error_message),
    };
};

export const deleteAllUpdateMatchesJob = (
    update: DeleteAllJobUpdate,
    identity: DeleteAllJobIdentity | null,
): boolean => {
    if (identity === null) return true;

    const expected = [identity.panelJobId, identity.elytraJobId].filter((value): value is string => value !== null);
    const received = [update.panelJobId, update.elytraJobId].filter((value): value is string => value !== null);

    // Legacy Elytra events did not expose a stable request identity. Admission
    // still guarantees one delete-all per server, so retain compatibility when
    // either side genuinely has no identifiers to compare.
    if (expected.length === 0 || received.length === 0) return true;

    return expected.some((value) => received.includes(value));
};

export const isActiveDeleteAllStatus = (status: DeleteAllJobStatus): boolean =>
    status === 'pending' || status === 'submitted' || status === 'running';

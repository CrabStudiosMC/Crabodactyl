import type { IntegrityCheckJobStatus, IntegrityCheckMode } from '@/api/server/backups/runIntegrityCheck';

export interface IntegrityJobUpdate {
    jobId: string | null;
    mode: IntegrityCheckMode;
    status: IntegrityCheckJobStatus;
    progress: number;
    message: string | null;
    error: string | null;
    integrityStatus: 'ok' | 'error' | null;
    checkedAt: string | null;
}

export interface IntegrityCheckRecord {
    status: 'ok' | 'error' | null;
    checkedAt: string | null;
    error: string | null;
}

export interface AuthoritativeIntegrityResult extends IntegrityCheckRecord {
    mode: IntegrityCheckMode;
    status: 'ok' | 'error';
}

export interface IntegrityModePresentation {
    label: string;
    description: string;
    requiresConfirmation: boolean;
    confirmationWarning: string | null;
}

const modes: IntegrityCheckMode[] = ['index', 'subset-5', 'full'];
const modeRanks: Record<IntegrityCheckMode, number> = {
    index: 1,
    'subset-5': 2,
    full: 3,
};
const lifecycleStatuses: IntegrityCheckJobStatus[] = [
    'pending',
    'submitted',
    'running',
    'completed',
    'failed',
    'cancelled',
];

const modePresentations: Record<IntegrityCheckMode, IntegrityModePresentation> = {
    index: {
        label: 'Quick check',
        description: 'Checks backup records for errors.',
        requiresConfirmation: false,
        confirmationWarning: null,
    },
    'subset-5': {
        label: 'Spot check',
        description: 'Checks a 5% sample of backup data.',
        requiresConfirmation: false,
        confirmationWarning: null,
    },
    full: {
        label: 'Full data check',
        description: 'Checks all backup data. Can take hours.',
        requiresConfirmation: true,
        confirmationWarning:
            "Rustic will read 100% of this server's backup repository. For a large S3 repository this can transfer the entire repository and run for hours, up to the node's configured integrity-check timeout.",
    },
};

const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

export const isIntegrityCheckMode = (value: unknown): value is IntegrityCheckMode =>
    typeof value === 'string' && modes.includes(value as IntegrityCheckMode);

export const isActiveIntegrityStatus = (status: IntegrityCheckJobStatus): boolean =>
    status === 'pending' || status === 'submitted' || status === 'running';

/**
 * A lifecycle failure can happen before Rustic inspects any repository (for
 * example while waiting for the repository lease). Only an explicit health
 * result is safe to persist as repository state.
 */
export const explicitIntegrityResult = (update: IntegrityJobUpdate): IntegrityCheckRecord | null => {
    if (update.integrityStatus === null) return null;

    return {
        status: update.integrityStatus,
        checkedAt: update.checkedAt,
        error: update.integrityStatus === 'error' ? update.error : null,
    };
};

/**
 * Reduce the per-mode session history using the same strength policy as the
 * Panel's durable server status. New failures always replace a healthy state,
 * but an unresolved failure can only be replaced by a same-or-stronger result.
 */
export const deriveAuthoritativeIntegrityResult = (
    records: Partial<Record<IntegrityCheckMode, IntegrityCheckRecord>>,
): AuthoritativeIntegrityResult | null => {
    const candidates = modes
        .map((mode) => ({ mode, ...records[mode] }))
        .filter(
            (candidate): candidate is AuthoritativeIntegrityResult =>
                (candidate.status === 'ok' || candidate.status === 'error') && candidate.checkedAt !== null,
        )
        .sort((left, right) => {
            const leftTimestamp = Date.parse(left.checkedAt as string);
            const rightTimestamp = Date.parse(right.checkedAt as string);
            const normalizedLeft = Number.isFinite(leftTimestamp) ? leftTimestamp : Number.NEGATIVE_INFINITY;
            const normalizedRight = Number.isFinite(rightTimestamp) ? rightTimestamp : Number.NEGATIVE_INFINITY;

            return normalizedLeft - normalizedRight || modeRanks[left.mode] - modeRanks[right.mode];
        });

    let authoritative: AuthoritativeIntegrityResult | null = null;
    for (const candidate of candidates) {
        if (authoritative === null) {
            authoritative = candidate;
            continue;
        }

        const isStrongEnough = modeRanks[candidate.mode] >= modeRanks[authoritative.mode];
        if (authoritative.status === 'ok' ? candidate.status === 'error' || isStrongEnough : isStrongEnough) {
            authoritative = candidate;
        }
    }

    return authoritative;
};

/**
 * Normalize both the active-jobs response and backup.status websocket events.
 * Keeping this parser strict prevents an unrelated backup event from clearing
 * an integrity check that is still running.
 */
export const parseIntegrityJobUpdate = (raw: unknown): IntegrityJobUpdate | null => {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }

    const payload = asRecord(parsed);
    const data = asRecord(payload.data);
    const result = asRecord(payload.result);
    const dataResult = asRecord(data.result);

    const operation = stringOrNull(payload.operation) ?? stringOrNull(data.operation);
    const jobType = stringOrNull(payload.job_type) ?? stringOrNull(payload.type);
    if (operation !== 'integrity' && jobType !== 'backup_integrity') return null;

    const mode = payload.mode ?? data.mode ?? result.mode ?? dataResult.mode;
    const status = payload.status;
    if (!isIntegrityCheckMode(mode) || !lifecycleStatuses.includes(status as IntegrityCheckJobStatus)) return null;

    const rawIntegrityStatus =
        payload.integrity_status ??
        data.integrity_status ??
        result.integrity_status ??
        dataResult.integrity_status ??
        result.status ??
        dataResult.status ??
        data.status;
    const integrityStatus = rawIntegrityStatus === 'ok' || rawIntegrityStatus === 'error' ? rawIntegrityStatus : null;

    const rawProgress = payload.progress;
    const progress = typeof rawProgress === 'number' && Number.isFinite(rawProgress) ? rawProgress : 0;

    return {
        // Elytra emits its internal job_id plus the stable Panel request_id;
        // Panel-originated events expose the same stable identity as job_id.
        // Prefer request_id so both event sources converge on one UI job.
        jobId: stringOrNull(payload.request_id) ?? stringOrNull(payload.job_id),
        mode,
        status: status as IntegrityCheckJobStatus,
        progress: Math.max(0, Math.min(100, progress)),
        message: stringOrNull(payload.message),
        error:
            stringOrNull(payload.integrity_error) ??
            stringOrNull(payload.error) ??
            stringOrNull(data.error) ??
            stringOrNull(result.error) ??
            stringOrNull(dataResult.error),
        integrityStatus,
        checkedAt:
            stringOrNull(payload.checked_at) ??
            stringOrNull(data.checked_at) ??
            stringOrNull(result.checked_at) ??
            stringOrNull(dataResult.checked_at),
    };
};

export const integrityModeLabel = (mode: IntegrityCheckMode): string => {
    return modePresentations[mode].label;
};

export const integrityModePresentation = (mode: IntegrityCheckMode): IntegrityModePresentation =>
    modePresentations[mode];

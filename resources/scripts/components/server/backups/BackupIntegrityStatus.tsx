import { ChevronDown } from '@gravity-ui/icons';
import { formatDistanceToNow } from 'date-fns';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import ConfirmationModal from '@/components/elements/ConfirmationModal';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import Spinner from '@/components/elements/Spinner';
import { SocketEvent } from '@/components/server/events';

import { httpErrorToHuman } from '@/api/http';
import runIntegrityCheck, {
    IntegrityCheckJobStatus,
    IntegrityCheckMode,
    getActiveIntegrityChecks,
} from '@/api/server/backups/runIntegrityCheck';

import { ServerContext } from '@/state/server';

import useWebsocketEvent from '@/plugins/useWebsocketEvent';

import {
    IntegrityCheckRecord,
    deriveAuthoritativeIntegrityResult,
    explicitIntegrityResult,
    integrityModeLabel,
    integrityModePresentation,
    isActiveIntegrityStatus,
    isIntegrityCheckMode,
    parseIntegrityJobUpdate,
} from './backupIntegrityState';

type PerModeState = Record<IntegrityCheckMode, IntegrityCheckRecord>;

type ActiveIntegrityJob = {
    jobId: string | null;
    mode: IntegrityCheckMode;
    status: IntegrityCheckJobStatus;
    progress: number;
};

interface StorageInfo {
    repository_usage_mb?: number;
    needs_pruning?: boolean;
    prune_state?: 'clean' | 'recommended' | 'unknown';
}

interface Props {
    storage?: StorageInfo;
    canPrune: boolean;
    canDeleteRepository: boolean;
    isPruning: boolean;
    deleteRepositoryDisabled: boolean;
    onPrune: () => void;
    onDeleteRepository: () => void;
}

const emptyCheck: IntegrityCheckRecord = { status: null, checkedAt: null, error: null };

type HealthLevel = 'healthy' | 'unhealthy' | 'unknown';

const healthMap: Record<HealthLevel, { dot: string; text: string; ring: string }> = {
    healthy: { dot: 'bg-green-400', text: 'text-green-300', ring: 'border-green-500/30' },
    unhealthy: { dot: 'bg-red-400', text: 'text-red-300', ring: 'border-red-500/30' },
    unknown: { dot: 'bg-zinc-400', text: 'text-zinc-300', ring: 'border-zinc-500/30' },
};

const activeColors = {
    dot: 'bg-amber-400 animate-pulse',
    text: 'text-amber-200',
    ring: 'border-amber-500/30',
};

const activeStatusRank: Partial<Record<IntegrityCheckJobStatus, number>> = {
    pending: 0,
    submitted: 1,
    running: 2,
};

const fullCheckPresentation = integrityModePresentation('full');

const MaintenanceStatusButton = ({
    storage,
    canPrune,
    canDeleteRepository,
    isPruning,
    deleteRepositoryDisabled,
    onPrune,
    onDeleteRepository,
}: Props) => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const initial = ServerContext.useStoreState((s) => s.server.data!.backupIntegrity);
    const initialMode = isIntegrityCheckMode(initial?.mode) ? initial.mode : null;

    const [state, setState] = useState<PerModeState>(() => ({
        index: initialMode === 'index' ? { ...initial } : { ...emptyCheck },
        'subset-5': initialMode === 'subset-5' ? { ...initial } : { ...emptyCheck },
        full: initialMode === 'full' ? { ...initial } : { ...emptyCheck },
    }));
    const [open, setOpen] = useState(false);
    const [confirmationMode, setConfirmationMode] = useState<IntegrityCheckMode | null>(null);
    const [activeJob, setActiveJobState] = useState<ActiveIntegrityJob | null>(null);
    const [hydrating, setHydrating] = useState(true);
    const [hydrationFailed, setHydrationFailed] = useState(false);
    const activeJobRef = useRef<ActiveIntegrityJob | null>(null);
    const activityToastRef = useRef<string | number | null>(null);
    const submissionGuardRef = useRef(false);
    const terminalJobIdsRef = useRef(new Set<string>());

    const setActiveJob = useCallback((job: ActiveIntegrityJob | null) => {
        activeJobRef.current = job;
        submissionGuardRef.current = job !== null;
        setActiveJobState(job);
    }, []);

    const showActivityToast = useCallback((job: ActiveIntegrityJob) => {
        const phase = job.status === 'running' ? 'running' : 'queued';
        const progress = job.status === 'running' && job.progress > 0 ? ` · ${Math.round(job.progress)}%` : '';
        const id = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>
                    {integrityModeLabel(job.mode)} {phase}…{progress}
                </span>
            </span>,
            {
                icon: <span aria-hidden />,
                ...(activityToastRef.current !== null ? { id: activityToastRef.current } : {}),
            },
        );
        activityToastRef.current = id;
    }, []);

    const storeResult = useCallback(
        (mode: IntegrityCheckMode, status: 'ok' | 'error', checkedAt: string | null, error: string | null) => {
            setState((previous) => ({
                ...previous,
                [mode]: {
                    status,
                    checkedAt: checkedAt ?? new Date().toISOString(),
                    error: status === 'error' ? error : null,
                },
            }));
        },
        [],
    );

    const finishJob = useCallback(
        (update: NonNullable<ReturnType<typeof parseIntegrityJobUpdate>>) => {
            if (update.jobId !== null) terminalJobIdsRef.current.add(update.jobId);
            const current = activeJobRef.current;
            const matchesActive =
                current === null || current.jobId === null || update.jobId === null || current.jobId === update.jobId;
            const toastId = matchesActive ? activityToastRef.current : null;
            const toastOptions = toastId !== null ? { id: toastId } : undefined;

            if (update.status === 'cancelled') {
                toast.info(`${integrityModeLabel(update.mode)} cancelled`, toastOptions);
            } else {
                const result = explicitIntegrityResult(update);
                const resultStatus = result?.status ?? null;
                const error = update.error ?? update.message ?? 'unknown error';

                if (result !== null) {
                    storeResult(update.mode, result.status, result.checkedAt, result.error);
                }

                if (resultStatus === 'ok') {
                    toast.success('Integrity check passed', toastOptions);
                } else if (resultStatus === 'error' || update.status === 'failed') {
                    toast.error(`Integrity check failed: ${error}`, toastOptions);
                } else {
                    // Do not infer a healthy repository merely because a job
                    // completed if its integrity result is absent.
                    toast.success('Integrity check completed', toastOptions);
                }
            }

            if (matchesActive) {
                activityToastRef.current = null;
                setActiveJob(null);
            }
        },
        [setActiveJob, storeResult],
    );

    const handleIntegrityUpdate = useCallback(
        (raw: unknown) => {
            const update = parseIntegrityJobUpdate(raw);
            if (update === null) return;

            if (!isActiveIntegrityStatus(update.status)) {
                if (update.jobId !== null && terminalJobIdsRef.current.has(update.jobId)) return;
                finishJob(update);
                return;
            }
            if (update.jobId !== null && terminalJobIdsRef.current.has(update.jobId)) return;

            const current = activeJobRef.current;
            if (current?.jobId && update.jobId && current.jobId !== update.jobId) return;
            if (current && (activeStatusRank[current.status] ?? -1) > (activeStatusRank[update.status] ?? -1)) {
                return;
            }

            const next: ActiveIntegrityJob = {
                jobId: update.jobId ?? current?.jobId ?? null,
                mode: update.mode,
                status: update.status,
                progress: Math.max(current?.progress ?? 0, update.progress),
            };
            setActiveJob(next);
            showActivityToast(next);
        },
        [finishJob, setActiveJob, showActivityToast],
    );

    useWebsocketEvent(SocketEvent.BACKUP_STATUS, handleIntegrityUpdate);

    useEffect(() => {
        let cancelled = false;

        getActiveIntegrityChecks(uuid)
            .then((jobs) => {
                if (cancelled) return;
                const active = jobs
                    .map((job) => parseIntegrityJobUpdate(job))
                    .find(
                        (job) =>
                            job !== null &&
                            isActiveIntegrityStatus(job.status) &&
                            (job.jobId === null || !terminalJobIdsRef.current.has(job.jobId)),
                    );

                if (active) {
                    const hydrated: ActiveIntegrityJob = {
                        jobId: active.jobId,
                        mode: active.mode,
                        status: active.status,
                        progress: active.progress,
                    };
                    setActiveJob(hydrated);
                    showActivityToast(hydrated);
                }
            })
            .catch(() => {
                if (cancelled) return;
                setHydrationFailed(true);
            })
            .finally(() => {
                if (!cancelled) setHydrating(false);
            });

        return () => {
            cancelled = true;
        };
    }, [setActiveJob, showActivityToast, uuid]);

    useEffect(
        () => () => {
            if (activityToastRef.current !== null) toast.dismiss(activityToastRef.current);
        },
        [],
    );

    const isRunning = activeJob !== null;
    const integrityUnavailable = hydrating || hydrationFailed || isRunning;
    const needsPruning = storage?.needs_pruning ?? storage?.prune_state === 'recommended';
    const pruneState = needsPruning ? 'recommended' : (storage?.prune_state ?? 'clean');
    const showPrune = canPrune;

    const authoritativeResult = deriveAuthoritativeIntegrityResult(state);
    const worst = authoritativeResult?.status ?? null;

    const level: HealthLevel = worst === 'error' ? 'unhealthy' : worst === 'ok' ? 'healthy' : 'unknown';
    const healthLabel = worst === 'error' ? 'Integrity failed' : worst === 'ok' ? 'Healthy' : 'Not checked';
    const label = activeJob
        ? activeJob.status === 'running'
            ? 'Checking integrity'
            : 'Integrity queued'
        : healthLabel;
    const colors = activeJob ? activeColors : healthMap[level];

    const run = async (mode: IntegrityCheckMode) => {
        setOpen(false);
        if (hydrating) {
            toast.info('Checking for an active integrity check. Please wait.');
            return;
        }
        if (hydrationFailed) {
            toast.error('Unable to verify whether an integrity check is active. Refresh the page before trying again.');
            return;
        }
        if (submissionGuardRef.current) {
            toast.info('An integrity check is already queued or running.');
            return;
        }

        const optimistic: ActiveIntegrityJob = { jobId: null, mode, status: 'pending', progress: 0 };
        setActiveJob(optimistic);
        showActivityToast(optimistic);

        try {
            const response = await runIntegrityCheck(uuid, mode);
            const update = parseIntegrityJobUpdate(response);
            if (update === null) throw new Error('The panel returned an invalid integrity job response.');

            // A very fast job can publish its terminal websocket event before
            // this submission acknowledgement reaches the browser. Do not let
            // the older pending response resurrect that completed job.
            if (update.jobId !== null && terminalJobIdsRef.current.has(update.jobId)) return;
            handleIntegrityUpdate(response);
        } catch (error) {
            const toastId = activityToastRef.current;
            activityToastRef.current = null;
            setActiveJob(null);
            toast.error(httpErrorToHuman(error), toastId !== null ? { id: toastId } : undefined);
        }
    };

    const requestRun = (mode: IntegrityCheckMode) => {
        const presentation = integrityModePresentation(mode);
        if (presentation.requiresConfirmation) {
            setOpen(false);
            setConfirmationMode(mode);
            return;
        }

        void run(mode);
    };

    const confirmRun = () => {
        const mode = confirmationMode;
        setConfirmationMode(null);
        if (mode !== null) void run(mode);
    };

    const lastCheckedLine = (record: IntegrityCheckRecord) => {
        if (!record.checkedAt) return 'not run this session';
        const checkedAt = new Date(record.checkedAt);
        if (Number.isNaN(checkedAt.getTime())) return record.status === 'ok' ? 'healthy' : 'failed';
        const when = formatDistanceToNow(checkedAt, { addSuffix: true });
        return `${record.status === 'ok' ? 'healthy' : record.status === 'error' ? 'failed' : '—'} · ${when}`;
    };

    const modeStatusLine = (mode: IntegrityCheckMode) => {
        if (hydrating) return 'checking for active jobs…';
        if (hydrationFailed) return 'active job status unavailable · refresh required';
        if (activeJob?.mode === mode) {
            const progress =
                activeJob.status === 'running' && activeJob.progress > 0 ? ` · ${activeJob.progress}%` : '';
            return `${activeJob.status === 'running' ? 'running' : 'queued'}${progress}`;
        }
        return lastCheckedLine(state[mode]);
    };

    return (
        <>
            <ConfirmationModal
                title='Run a full data check?'
                buttonText='Start Full Data Check'
                visible={confirmationMode === 'full'}
                onConfirmed={confirmRun}
                onModalDismissed={() => setConfirmationMode(null)}
                disabled={integrityUnavailable}
            >
                <div className='space-y-3 text-sm'>
                    <p>{fullCheckPresentation.confirmationWarning}</p>
                    <p className='text-zinc-400'>
                        The check is read-only, but it can place significant load on S3, networking, and the backup
                        repository. Run it during a quiet period.
                    </p>
                </div>
            </ConfirmationModal>
            <DropdownMenu open={open} onOpenChange={setOpen}>
                <DropdownMenuTrigger asChild>
                    <button
                        type='button'
                        className={`inline-flex items-center justify-center gap-2 h-10 px-4 py-2 rounded-lg border bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors text-sm font-medium cursor-pointer ${colors.ring} ${colors.text}`}
                        aria-label={`Backup maintenance: ${label}`}
                        aria-busy={isRunning}
                    >
                        <span aria-hidden className={`w-2 h-2 rounded-full ${colors.dot}`} />
                        <span>Backup maintenance</span>
                        <ChevronDown width={14} height={14} fill='currentColor' className='opacity-60' />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align='end'
                    className='w-72 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06]'
                >
                    <DropdownMenuLabel className='text-xs text-zinc-400 font-normal'>
                        Repository integrity · {label}
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                        className='cursor-pointer'
                        onSelect={() => requestRun('index')}
                        disabled={integrityUnavailable}
                    >
                        <div className='flex flex-col w-full'>
                            <span className='text-sm text-zinc-100'>Quick check</span>
                            <span className='text-[11px] text-zinc-500'>{modeStatusLine('index')}</span>
                        </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        className='cursor-pointer'
                        onSelect={() => requestRun('subset-5')}
                        disabled={integrityUnavailable}
                    >
                        <div className='flex flex-col w-full'>
                            <span className='text-sm text-zinc-100'>Spot-read 5%</span>
                            <span className='text-[11px] text-zinc-500'>{modeStatusLine('subset-5')}</span>
                        </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        className='cursor-pointer'
                        onSelect={() => requestRun('full')}
                        disabled={integrityUnavailable}
                    >
                        <div className='flex flex-col w-full'>
                            <span className='text-sm text-zinc-100'>{fullCheckPresentation.label}</span>
                            <span className='text-[11px] text-amber-300/80'>{fullCheckPresentation.description}</span>
                            <span className='text-[11px] text-zinc-500'>{modeStatusLine('full')}</span>
                        </div>
                    </DropdownMenuItem>
                    {showPrune && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className='text-xs text-zinc-400 font-normal'>Storage</DropdownMenuLabel>
                            <DropdownMenuItem
                                className='cursor-pointer'
                                onSelect={(e) => {
                                    if (isPruning) {
                                        e.preventDefault();
                                        return;
                                    }
                                    setOpen(false);
                                    onPrune();
                                }}
                                disabled={isPruning}
                            >
                                <div className='flex flex-col w-full'>
                                    <span className='text-sm text-zinc-100'>Prune now</span>
                                    <span className='text-[11px] text-zinc-500'>
                                        {pruneState === 'recommended'
                                            ? 'Repository cleanup recommended · checked hourly'
                                            : pruneState === 'unknown'
                                              ? 'Cleanup status unknown · run once to establish a baseline'
                                              : 'No cleanup pending · manual prune available'}
                                    </span>
                                </div>
                            </DropdownMenuItem>
                        </>
                    )}
                    {canDeleteRepository && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className='text-xs text-red-300/80 font-normal'>
                                Danger zone
                            </DropdownMenuLabel>
                            <DropdownMenuItem
                                className='cursor-pointer'
                                onSelect={(event) => {
                                    if (deleteRepositoryDisabled) {
                                        event.preventDefault();
                                        return;
                                    }
                                    setOpen(false);
                                    onDeleteRepository();
                                }}
                                disabled={deleteRepositoryDisabled}
                            >
                                <div className='flex flex-col w-full'>
                                    <span className='text-sm text-red-300'>Delete repository</span>
                                    <span className='text-[11px] text-zinc-500'>
                                        Permanently remove this server&apos;s complete backup history
                                    </span>
                                </div>
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
};

export default MaintenanceStatusButton;

import { BroomMotion, ChartPie, ChevronDown, ListCheck, ShieldCheck, TrashBin } from '@gravity-ui/icons';
import { formatDistanceToNow } from 'date-fns';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import ConfirmationModal from '@/components/elements/ConfirmationModal';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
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
    message: string | null;
    startedAt: number;
};

interface StorageInfo {
    repository_usage_mb?: number;
    needs_pruning?: boolean;
    prune_state?: 'clean' | 'recommended' | 'unknown';
}

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    isDeletingAll: boolean;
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
    text: 'text-amber-200',
    ring: 'border-amber-500/30',
};

const activeStatusRank: Partial<Record<IntegrityCheckJobStatus, number>> = {
    pending: 0,
    submitted: 1,
    running: 2,
};

const fullCheckPresentation = integrityModePresentation('full');
const checkIcons = { index: ListCheck, 'subset-5': ChartPie, full: ShieldCheck };

const CheckActivity = ({ job }: { job: ActiveIntegrityJob }) => {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const interval = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(interval);
    }, []);

    const seconds = Math.max(0, Math.floor((now - job.startedAt) / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
    const elapsed = `${hours ? `${hours}:` : ''}${minutes}:${String(seconds % 60).padStart(2, '0')}`;
    const operation = job.status === 'running' ? job.message || 'Checking repository' : 'Queued';

    return (
        <div className='flex items-center gap-2'>
            <Spinner size='small' />
            <div className='flex min-w-0 flex-col gap-0.5'>
                <span className='flex items-baseline gap-2 text-sm font-semibold text-zinc-100'>
                    {integrityModeLabel(job.mode)}
                    <span
                        role='timer'
                        aria-label='Elapsed time'
                        className='text-xs font-medium text-amber-200 tabular-nums'
                    >
                        {elapsed}
                    </span>
                </span>
                <span className='text-xs font-normal text-zinc-300'>{operation}</span>
            </div>
        </div>
    );
};

const MaintenanceStatusButton = ({
    open,
    onOpenChange,
    isDeletingAll,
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
    const [confirmationMode, setConfirmationMode] = useState<IntegrityCheckMode | null>(null);
    const [activeJob, setActiveJobState] = useState<ActiveIntegrityJob | null>(null);
    const [hydrating, setHydrating] = useState(true);
    const [hydrationFailed, setHydrationFailed] = useState(false);
    const activeJobRef = useRef<ActiveIntegrityJob | null>(null);
    const submissionGuardRef = useRef(false);
    const terminalJobIdsRef = useRef(new Set<string>());

    const setActiveJob = useCallback((job: ActiveIntegrityJob | null) => {
        activeJobRef.current = job;
        submissionGuardRef.current = job !== null;
        setActiveJobState(job);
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
            const check = integrityModeLabel(update.mode);
            const outcome = update.status === 'cancelled' ? null : explicitIntegrityResult(update);
            if (outcome?.status) {
                storeResult(update.mode, outcome.status, outcome.checkedAt, outcome.error);
            }

            if (!matchesActive) return;
            setActiveJob(null);
            if (update.status === 'cancelled') {
                toast.info(`${check} cancelled.`);
            } else if (outcome?.status === 'error' || update.status === 'failed') {
                const detail = update.error ?? update.message;
                toast.error(`${check} failed. ${detail ?? ''}`.trim());
            } else if (outcome?.status === 'ok') {
                toast.success(`${check} passed.`);
            } else {
                toast.info(`${check} completed without a result.`);
            }
        },
        [setActiveJob, storeResult],
    );

    const handleIntegrityUpdate = useCallback(
        (raw: unknown, createdAt?: string | null) => {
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

            const created = createdAt ? Date.parse(createdAt) : NaN;
            const next: ActiveIntegrityJob = {
                jobId: update.jobId ?? current?.jobId ?? null,
                mode: update.mode,
                status: update.status,
                progress: Math.max(current?.progress ?? 0, update.progress),
                message: current && current.progress > update.progress ? current.message : update.message,
                startedAt: Number.isFinite(created) ? created : (current?.startedAt ?? Date.now()),
            };
            setActiveJob(next);
        },
        [finishJob, setActiveJob],
    );

    useWebsocketEvent(SocketEvent.BACKUP_STATUS, handleIntegrityUpdate);

    useEffect(() => {
        let cancelled = false;

        getActiveIntegrityChecks(uuid)
            .then((jobs) => {
                if (cancelled) return;
                for (const job of jobs) {
                    if (isActiveIntegrityStatus(job.status)) handleIntegrityUpdate(job, job.created_at);
                    if (activeJobRef.current) break;
                }
            })
            .catch(() => {
                if (cancelled) return;
                setHydrationFailed(true);
                toast.error('Could not load active backup checks. Refresh the page to try again.');
            })
            .finally(() => {
                if (!cancelled) setHydrating(false);
            });

        return () => {
            cancelled = true;
        };
    }, [handleIntegrityUpdate, uuid]);

    const isRunning = activeJob !== null || isPruning || isDeletingAll;
    const integrityUnavailable = hydrating || hydrationFailed || isRunning;
    const needsPruning = storage?.needs_pruning ?? storage?.prune_state === 'recommended';
    const pruneState = needsPruning ? 'recommended' : (storage?.prune_state ?? 'clean');
    const showPrune = canPrune || isPruning;

    const authoritativeResult = deriveAuthoritativeIntegrityResult(state);
    const worst = authoritativeResult?.status ?? null;

    const level: HealthLevel = hydrationFailed
        ? 'unknown'
        : worst === 'error'
          ? 'unhealthy'
          : worst === 'ok'
            ? 'healthy'
            : 'unknown';
    const healthLabel = hydrationFailed
        ? 'Status unavailable'
        : worst === 'error'
          ? 'Check failed'
          : worst === 'ok'
            ? 'Healthy'
            : 'Not checked';
    const label = activeJob ? (activeJob.status === 'running' ? 'Checking' : 'Queued') : healthLabel;
    const colors = activeJob ? activeColors : healthMap[level];

    const run = async (mode: IntegrityCheckMode) => {
        if (integrityUnavailable || submissionGuardRef.current) return;

        const optimistic: ActiveIntegrityJob = {
            jobId: null,
            mode,
            status: 'pending',
            progress: 0,
            message: null,
            startedAt: Date.now(),
        };
        setActiveJob(optimistic);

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
            setActiveJob(null);
            toast.error(httpErrorToHuman(error));
        }
    };

    const requestRun = (mode: IntegrityCheckMode) => {
        const presentation = integrityModePresentation(mode);
        if (presentation.requiresConfirmation) {
            onOpenChange(false);
            setConfirmationMode(mode);
            return;
        }

        void run(mode);
    };

    const confirmRun = () => {
        const mode = confirmationMode;
        setConfirmationMode(null);
        if (mode !== null) {
            onOpenChange(true);
            void run(mode);
        }
    };

    const checkedAt = Date.parse(authoritativeResult?.checkedAt ?? '');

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
            <DropdownMenu open={open} onOpenChange={onOpenChange}>
                <DropdownMenuTrigger asChild>
                    <button
                        type='button'
                        className={`inline-flex items-center justify-center gap-2 h-10 px-4 py-2 rounded-lg border bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors text-sm font-medium cursor-pointer ${colors.ring} ${colors.text}`}
                        aria-label={`Backup maintenance: ${label}`}
                        aria-busy={isRunning}
                    >
                        <span aria-hidden className='grid size-4 shrink-0 place-items-center'>
                            {isRunning ? (
                                <Spinner size='small' />
                            ) : (
                                <span className={`size-2 rounded-full ${healthMap[level].dot}`} />
                            )}
                        </span>
                        <span>Backup maintenance</span>
                        <ChevronDown width={14} height={14} fill='currentColor' className='opacity-60' />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align='end'
                    collisionPadding={8}
                    className='w-84 max-w-[calc(100vw-1rem)] max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06]'
                >
                    <DropdownMenuLabel className='flex items-center justify-between px-3 py-1.5 text-xs font-medium text-zinc-400'>
                        Backup checks
                        <span
                            className={`flex items-center gap-1.5 ${colors.text}`}
                            title={
                                !activeJob && Number.isFinite(checkedAt)
                                    ? `Checked ${formatDistanceToNow(checkedAt, { addSuffix: true })}`
                                    : undefined
                            }
                        >
                            {!activeJob && (
                                <span aria-hidden className={`size-1.5 rounded-full ${healthMap[level].dot}`} />
                            )}
                            {label}
                        </span>
                    </DropdownMenuLabel>
                    <DropdownMenuGroup className='space-y-1'>
                        {(['index', 'subset-5', 'full'] as const).map((mode) => {
                            const { label, description } = integrityModePresentation(mode);
                            const active = activeJob?.mode === mode;
                            const Icon = checkIcons[mode];

                            return (
                                <DropdownMenuItem
                                    key={mode}
                                    className={`gap-3 px-3 py-2.5 font-medium ${active ? 'data-disabled:opacity-100' : 'cursor-pointer'}`}
                                    onSelect={(event) => {
                                        event.preventDefault();
                                        requestRun(mode);
                                    }}
                                    disabled={integrityUnavailable}
                                >
                                    {active ? (
                                        <CheckActivity job={activeJob} />
                                    ) : (
                                        <>
                                            <Icon aria-hidden className='size-4 shrink-0 text-zinc-300' />
                                            <div className='flex flex-col gap-0.5'>
                                                <span className='text-zinc-100'>{label}</span>
                                                <span className='text-xs font-normal text-zinc-400'>{description}</span>
                                            </div>
                                        </>
                                    )}
                                </DropdownMenuItem>
                            );
                        })}
                    </DropdownMenuGroup>
                    {showPrune && (
                        <>
                            <DropdownMenuSeparator className='mx-2 my-1' />
                            <DropdownMenuItem
                                className={`gap-3 px-3 py-2.5 font-medium ${isPruning ? 'data-disabled:opacity-100' : 'cursor-pointer'}`}
                                onSelect={(event) => {
                                    event.preventDefault();
                                    onPrune();
                                }}
                                disabled={isRunning || deleteRepositoryDisabled}
                            >
                                {isPruning ? (
                                    <Spinner size='small' />
                                ) : (
                                    <BroomMotion aria-hidden className='size-4 shrink-0 text-zinc-300' />
                                )}
                                <div className='flex flex-col gap-0.5'>
                                    <span className='text-zinc-100'>
                                        {isPruning ? 'Cleaning up storage…' : 'Clean up storage'}
                                        {!isPruning && pruneState === 'recommended' && (
                                            <span className='ml-2 text-xs text-amber-200'>Recommended</span>
                                        )}
                                    </span>
                                    <span className='text-xs font-normal text-zinc-400'>
                                        {!isPruning && pruneState === 'clean'
                                            ? 'No cleanup needed right now.'
                                            : 'Frees up space left by deleted backups.'}
                                    </span>
                                </div>
                            </DropdownMenuItem>
                        </>
                    )}
                    {canDeleteRepository && (
                        <>
                            <DropdownMenuSeparator className='mx-2 my-1' />
                            <DropdownMenuItem
                                className={`gap-3 px-3 py-2.5 font-medium focus:bg-red-500/10 ${isDeletingAll ? 'data-disabled:opacity-100' : 'cursor-pointer'}`}
                                onSelect={onDeleteRepository}
                                disabled={deleteRepositoryDisabled || isRunning}
                            >
                                {isDeletingAll ? (
                                    <Spinner size='small' />
                                ) : (
                                    <TrashBin aria-hidden className='size-4 shrink-0 text-red-300' />
                                )}
                                <div className='flex flex-col gap-0.5'>
                                    <span className='text-red-300'>
                                        {isDeletingAll ? 'Deleting all backups…' : 'Delete all backups'}
                                    </span>
                                    <span className='text-xs font-normal text-zinc-400'>This can’t be undone.</span>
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

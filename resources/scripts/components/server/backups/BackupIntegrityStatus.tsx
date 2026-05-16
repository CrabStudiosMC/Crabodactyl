import { ChevronDown } from '@gravity-ui/icons';
import { formatDistanceToNow } from 'date-fns';
import { useState } from 'react';
import { toast } from 'sonner';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';

import { httpErrorToHuman } from '@/api/http';
import runIntegrityCheck, { IntegrityCheckMode } from '@/api/server/backups/runIntegrityCheck';

import { ServerContext } from '@/state/server';

type CheckRecord = {
    status: 'ok' | 'error' | null;
    checkedAt: string | null;
    error: string | null;
};

type PerModeState = {
    index: CheckRecord;
    subset5: CheckRecord;
};

interface StorageInfo {
    repository_usage_mb?: number;
    overhead_mb?: number;
}

interface Props {
    storage?: StorageInfo;
    canPrune: boolean;
    isPruning: boolean;
    onPrune: () => void;
}

const emptyCheck: CheckRecord = { status: null, checkedAt: null, error: null };

const formatMb = (mb: number | undefined | null): string => {
    if (mb == null) return '0MB';
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)}GB`;
    return `${mb.toFixed(0)}MB`;
};

type HealthLevel = 'healthy' | 'unhealthy' | 'unknown';

const healthMap: Record<HealthLevel, { dot: string; text: string; ring: string }> = {
    healthy: { dot: 'bg-green-400', text: 'text-green-300', ring: 'border-green-500/30' },
    unhealthy: { dot: 'bg-red-400', text: 'text-red-300', ring: 'border-red-500/30' },
    unknown: { dot: 'bg-zinc-400', text: 'text-zinc-300', ring: 'border-zinc-500/30' },
};

const MaintenanceStatusButton = ({ storage, canPrune, isPruning, onPrune }: Props) => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const initial = ServerContext.useStoreState((s) => s.server.data!.backupIntegrity);

    const [state, setState] = useState<PerModeState>(() => ({
        index: initial?.mode === 'index' ? { ...initial } : emptyCheck,
        subset5: initial?.mode === 'subset-5' ? { ...initial } : emptyCheck,
    }));
    const [open, setOpen] = useState(false);
    const [runningMode, setRunningMode] = useState<IntegrityCheckMode | null>(null);
    const isRunning = runningMode !== null;

    const overheadMb = storage?.overhead_mb ?? 0;
    const hasOverhead = overheadMb > 0;
    const showPrune = canPrune;

    const worst =
        state.index.status === 'error' || state.subset5.status === 'error'
            ? 'error'
            : state.index.status === 'ok' || state.subset5.status === 'ok'
              ? 'ok'
              : null;

    const level: HealthLevel = worst === 'error' ? 'unhealthy' : worst === 'ok' ? 'healthy' : 'unknown';
    const label = worst === 'error' ? 'Integrity failed' : worst === 'ok' ? 'Healthy' : 'Not checked';
    const colors = healthMap[level];

    const integrityLoadingToast = (mode: IntegrityCheckMode) => {
        const name = mode === 'index' ? 'Quick check' : 'Spot-read 5%';
        return toast.loading(
            <span className='flex items-center gap-2'>
                <span
                    aria-hidden
                    className='w-4 h-4 shrink-0 rounded-full border-2 border-white/20 border-t-white animate-spin'
                />
                <span>{name} running…</span>
            </span>,
            { icon: <span aria-hidden /> },
        );
    };

    const run = (mode: IntegrityCheckMode) => {
        if (isRunning) {
            setOpen(false);
            toast.info('An integrity check is already running.');
            return;
        }
        setOpen(false);
        setRunningMode(mode);
        const toastId = integrityLoadingToast(mode);
        runIntegrityCheck(uuid, mode)
            .then((result) => {
                setState((prev) => ({
                    ...prev,
                    [mode === 'index' ? 'index' : 'subset5']: {
                        status: result.status,
                        checkedAt: result.checked_at,
                        error: result.error ?? null,
                    },
                }));
                if (result.status === 'ok') {
                    toast.success('Integrity check passed', { id: toastId });
                } else {
                    toast.error(`Integrity check failed: ${result.error ?? 'unknown error'}`, { id: toastId });
                }
            })
            .catch((error) => toast.error(httpErrorToHuman(error), { id: toastId }))
            .finally(() => setRunningMode(null));
    };

    const lastCheckedLine = (record: CheckRecord) => {
        if (!record.checkedAt) return 'not run this session';
        const when = formatDistanceToNow(new Date(record.checkedAt), { addSuffix: true });
        return `${record.status === 'ok' ? 'healthy' : record.status === 'error' ? 'failed' : '—'} · ${when}`;
    };

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <button
                    type='button'
                    className={`inline-flex items-center justify-center gap-2 h-10 px-4 py-2 rounded-lg border bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors text-sm font-medium cursor-pointer ${colors.ring} ${colors.text}`}
                    aria-label={`Maintenance: ${label}`}
                >
                    <span aria-hidden className={`w-2 h-2 rounded-full ${colors.dot}`} />
                    <span>{label}</span>
                    <ChevronDown width={14} height={14} fill='currentColor' className='opacity-60' />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align='end'
                className='w-72 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06]'
            >
                <DropdownMenuLabel className='text-xs text-zinc-400 font-normal'>Integrity</DropdownMenuLabel>
                <DropdownMenuItem className='cursor-pointer' onSelect={() => run('index')} disabled={isRunning}>
                    <div className='flex flex-col w-full'>
                        <span className='text-sm text-zinc-100'>Quick check</span>
                        <span className='text-[11px] text-zinc-500'>
                            {runningMode === 'index' ? 'running…' : lastCheckedLine(state.index)}
                        </span>
                    </div>
                </DropdownMenuItem>
                <DropdownMenuItem className='cursor-pointer' onSelect={() => run('subset-5')} disabled={isRunning}>
                    <div className='flex flex-col w-full'>
                        <span className='text-sm text-zinc-100'>Spot-read 5%</span>
                        <span className='text-[11px] text-zinc-500'>
                            {runningMode === 'subset-5' ? 'running…' : lastCheckedLine(state.subset5)}
                        </span>
                    </div>
                </DropdownMenuItem>
                {showPrune && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className='text-xs text-zinc-400 font-normal'>Storage</DropdownMenuLabel>
                        <DropdownMenuItem
                            className='cursor-pointer'
                            onSelect={(e) => {
                                if (isPruning || !hasOverhead) {
                                    e.preventDefault();
                                    return;
                                }
                                setOpen(false);
                                onPrune();
                            }}
                            disabled={isPruning || !hasOverhead}
                        >
                            <div className='flex flex-col w-full'>
                                <span className='text-sm text-zinc-100'>Prune now</span>
                                <span className='text-[11px] text-zinc-500'>
                                    {hasOverhead
                                        ? `${formatMb(overheadMb)} reclaimable · auto-prunes daily`
                                        : 'No reclaimable overhead'}
                                </span>
                            </div>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

export default MaintenanceStatusButton;

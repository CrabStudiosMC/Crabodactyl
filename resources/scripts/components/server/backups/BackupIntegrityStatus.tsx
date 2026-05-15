import { formatDistanceToNow } from 'date-fns';
import { useState } from 'react';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import Spinner from '@/components/elements/Spinner';

import { httpErrorToHuman } from '@/api/http';
import runIntegrityCheck, { IntegrityCheckMode } from '@/api/server/backups/runIntegrityCheck';

import { ServerContext } from '@/state/server';

type LiveState = {
    status: 'ok' | 'error' | null;
    mode: string | null;
    checkedAt: string | null;
    error: string | null;
};

const labelForMode = (mode: string | null): string => {
    switch (mode) {
        case 'index':
            return 'index';
        case 'subset-5':
            return '5% sample';
        case 'full':
            return 'full read';
        default:
            return mode ?? '';
    }
};

const Badge = ({ state }: { state: LiveState }) => {
    if (!state.status) {
        return (
            <span className='bg-zinc-500/15 border border-zinc-500/30 py-0.5 px-2 rounded text-zinc-300 text-xs font-medium'>
                No integrity check yet
            </span>
        );
    }
    if (state.status === 'ok') {
        return (
            <span className='bg-green-500/20 border border-green-500/30 py-0.5 px-2 rounded text-green-300 text-xs font-medium'>
                Healthy ({labelForMode(state.mode)})
            </span>
        );
    }
    return (
        <span className='bg-red-500/20 border border-red-500/30 py-0.5 px-2 rounded text-red-300 text-xs font-medium'>
            Integrity check failed ({labelForMode(state.mode)})
        </span>
    );
};

const BackupIntegrityStatus = () => {
    const uuid = ServerContext.useStoreState((s) => s.server.data!.uuid);
    const initial = ServerContext.useStoreState((s) => s.server.data!.backupIntegrity);
    const [state, setState] = useState<LiveState>(initial);
    const [runningMode, setRunningMode] = useState<IntegrityCheckMode | null>(null);
    const running = runningMode !== null;

    const run = async (mode: IntegrityCheckMode) => {
        setRunningMode(mode);
        try {
            const result = await runIntegrityCheck(uuid, mode);
            setState({
                status: result.status,
                mode: result.mode,
                checkedAt: result.checked_at,
                error: result.error ?? null,
            });
            if (result.status === 'ok') {
                toast.success('Integrity check passed.');
            } else {
                toast.error(`Integrity check failed: ${result.error ?? 'unknown error'}`);
            }
        } catch (error) {
            toast.error(httpErrorToHuman(error));
        } finally {
            setRunningMode(null);
        }
    };

    const lastCheckedLabel = state.checkedAt
        ? `Last checked ${formatDistanceToNow(new Date(state.checkedAt), { addSuffix: true })}`
        : 'No previous check';

    return (
        <div className='mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 rounded-xl bg-[#ffffff08] border border-zinc-700'>
            <div className='flex flex-col gap-1'>
                <div className='flex items-center gap-3'>
                    <span className='text-sm font-medium text-zinc-200'>Backup repository integrity</span>
                    <Badge state={state} />
                </div>
                <p className='text-xs text-zinc-400'>{lastCheckedLabel}</p>
                {state.status === 'error' && state.error && <p className='text-xs text-red-400 mt-1'>{state.error}</p>}
            </div>
            <div className='flex gap-2'>
                <ActionButton variant='secondary' onClick={() => run('index')} disabled={running}>
                    <span className='flex items-center gap-2'>
                        {runningMode === 'index' && <Spinner size='small' />}
                        Run quick check
                    </span>
                </ActionButton>
                <ActionButton variant='secondary' onClick={() => run('subset-5')} disabled={running}>
                    <span className='flex items-center gap-2'>
                        {runningMode === 'subset-5' && <Spinner size='small' />}
                        Spot-read 5%
                    </span>
                </ActionButton>
            </div>
        </div>
    );
};

export default BackupIntegrityStatus;

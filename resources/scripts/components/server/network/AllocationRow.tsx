// Modified by Crabodactyl.
import { AntennaSignal, CrownDiamond, TrashBin } from '@gravity-ui/icons';
import { memo, useCallback, useEffect, useState } from 'react';
import isEqual from 'react-fast-compare';

import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import CopyOnClick from '@/components/elements/CopyOnClick';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';

import { ip } from '@/lib/formatters';

import { Allocation } from '@/api/server/getServer';
import deleteServerAllocation from '@/api/server/network/deleteServerAllocation';
import setPrimaryServerAllocation from '@/api/server/network/setPrimaryServerAllocation';
import setServerAllocationNotes from '@/api/server/network/setServerAllocationNotes';
import getServerAllocations from '@/api/swr/getServerAllocations';

import { ServerContext } from '@/state/server';

import { useFlashKey } from '@/plugins/useFlash';

interface Props {
    allocation: Allocation;
}

const AllocationRow = ({ allocation }: Props) => {
    const [deleteLoading, setDeleteLoading] = useState(false);
    const [notesValue, setNotesValue] = useState(allocation.notes || '');
    const [notesSaving, setNotesSaving] = useState(false);
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const { clearFlashes, clearAndAddHttpError } = useFlashKey('server:network');
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const { mutate } = getServerAllocations();

    useEffect(() => {
        setNotesValue(allocation.notes || '');
    }, [allocation.notes]);

    const commitNotes = useCallback(() => {
        const next = notesValue.trim() === '' ? '' : notesValue;
        if (next === (allocation.notes || '')) return;

        setNotesSaving(true);
        clearFlashes();
        setServerAllocationNotes(uuid, allocation.id, next)
            .then(() => mutate((data) => data?.map((a) => (a.id === allocation.id ? { ...a, notes: next } : a)), false))
            .catch((error) => clearAndAddHttpError(error))
            .then(() => setNotesSaving(false));
    }, [uuid, allocation.id, allocation.notes, notesValue, mutate, clearFlashes, clearAndAddHttpError]);

    const allocationString = allocation.alias
        ? `${allocation.alias}:${allocation.port}`
        : `${ip(allocation.ip)}:${allocation.port}`;

    const setPrimaryAllocation = () => {
        clearFlashes();
        mutate((data) => data?.map((a) => ({ ...a, isDefault: a.id === allocation.id })), false);

        setPrimaryServerAllocation(uuid, allocation.id).catch((error) => {
            clearAndAddHttpError(error);
            mutate();
        });
    };

    const deleteAllocation = () => {
        setShowDeleteDialog(false);
        clearFlashes();
        setDeleteLoading(true);

        deleteServerAllocation(uuid, allocation.id)
            .then(() => {
                mutate((data) => data?.filter((a) => a.id !== allocation.id), false);
            })
            .catch((error) => clearAndAddHttpError(error))
            .then(() => setDeleteLoading(false));
    };

    return (
        <>
            <div className='flex flex-col md:flex-row md:items-center px-4 py-2.5 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-2 md:gap-0'>
                {/* Address */}
                <div className='md:w-128 md:pr-6 min-w-0 flex items-center gap-3 shrink-0'>
                    <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                        <AntennaSignal width={14} height={14} fill='currentColor' className='text-zinc-400' />
                    </div>
                    <CopyOnClick text={allocationString}>
                        <span className='font-mono text-sm text-zinc-100 truncate cursor-pointer hover:text-white transition-colors'>
                            {allocation.alias ? allocation.alias : ip(allocation.ip)}:{allocation.port}
                        </span>
                    </CopyOnClick>
                    {allocation.isDefault && (
                        <span className='flex items-center gap-1 text-[10px] uppercase tracking-wide text-brand font-semibold bg-brand/10 border border-brand/20 px-1.5 py-0.5 rounded'>
                            <CrownDiamond width={10} height={10} fill='currentColor' />
                            Primary
                        </span>
                    )}
                </div>

                {/* Notes — inline editable, save on blur/Enter */}
                <div className='flex-1 min-w-0 md:pr-6 flex items-center gap-2'>
                    <Can
                        action={'allocation.update'}
                        renderOnError={<span className='text-xs text-zinc-500'>{allocation.notes || '—'}</span>}
                    >
                        <input
                            type='text'
                            value={notesValue}
                            onChange={(e) => setNotesValue(e.target.value)}
                            onBlur={commitNotes}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    (e.target as HTMLInputElement).blur();
                                } else if (e.key === 'Escape') {
                                    setNotesValue(allocation.notes || '');
                                    (e.target as HTMLInputElement).blur();
                                }
                            }}
                            placeholder='Add notes…'
                            className='flex-1 min-w-0 bg-transparent border border-transparent hover:border-[#ffffff14] focus:border-[#ffffff25] focus:bg-[#ffffff06] rounded px-2 py-1 text-sm text-zinc-300 placeholder:text-zinc-600 focus:outline-none transition-colors'
                        />
                        {notesSaving && <Spinner size='small' />}
                    </Can>
                </div>

                {/* Actions */}
                <div className='flex items-center justify-end gap-1 shrink-0'>
                    <Can action={'allocation.update'}>
                        <ActionButton
                            variant='secondary'
                            size='sm'
                            onClick={setPrimaryAllocation}
                            disabled={allocation.isDefault}
                            title={
                                allocation.isDefault
                                    ? 'This is already the primary allocation'
                                    : 'Make this the primary allocation'
                            }
                            className='gap-1.5'
                        >
                            <CrownDiamond width={14} height={14} fill='currentColor' />
                            Make Primary
                        </ActionButton>
                    </Can>
                    <Can action={'allocation.delete'}>
                        <ActionButton
                            variant='danger'
                            size='sm'
                            onClick={() => setShowDeleteDialog(true)}
                            disabled={allocation.isDefault || deleteLoading}
                            aria-label='Delete allocation'
                            title={
                                allocation.isDefault ? 'Cannot delete the primary allocation' : 'Delete this allocation'
                            }
                            className='p-2'
                        >
                            {deleteLoading ? (
                                <Spinner size='small' />
                            ) : (
                                <TrashBin width={14} height={14} fill='currentColor' />
                            )}
                        </ActionButton>
                    </Can>
                </div>
            </div>
            <Dialog.Confirm
                open={showDeleteDialog}
                onClose={() => setShowDeleteDialog(false)}
                title={'Delete Allocation'}
                confirm={'Delete'}
                onConfirmed={deleteAllocation}
            >
                Are you sure you want to delete this allocation? This action cannot be undone.
            </Dialog.Confirm>
        </>
    );
};

export default memo(AllocationRow, isEqual);

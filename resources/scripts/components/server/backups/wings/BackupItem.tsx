import { Cloud, EllipsisVertical } from '@gravity-ui/icons';
import { format, formatDistanceToNow } from 'date-fns';
import { useRef } from 'react';

import Can from '@/components/elements/Can';
import { ContextMenu, ContextMenuTrigger } from '@/components/elements/ContextMenu';
import Spinner from '@/components/elements/Spinner';
import { SocketEvent } from '@/components/server/events';

import { bytesToString } from '@/lib/formatters';

import { ServerBackup } from '@/api/server/types';
import getServerBackups from '@/api/swr/getServerBackups';

import useWebsocketEvent from '@/plugins/useWebsocketEvent';

import BackupContextMenu from './BackupContextMenu';

interface Props {
    backup: ServerBackup;
}

const BackupItem = ({ backup }: Props) => {
    const { mutate } = getServerBackups();

    useWebsocketEvent(`${SocketEvent.BACKUP_COMPLETED}:${backup.uuid}` as SocketEvent, async (data) => {
        try {
            const parsed = JSON.parse(data);

            await mutate(
                (data) => ({
                    ...data!,
                    items: data!.items.map((b) =>
                        b.uuid !== backup.uuid
                            ? b
                            : {
                                  ...b,
                                  isSuccessful: parsed.is_successful || true,
                                  checksum: (parsed.checksum_type || '') + ':' + (parsed.checksum || ''),
                                  bytes: parsed.file_size || 0,
                                  completedAt: new Date(),
                              },
                    ),
                }),
                false,
            );
        } catch (e) {
            console.warn(e);
        }
    });

    const isInProgress = !backup.completedAt;

    // Inlined to avoid remounting the Spinner on every parent re-render
    // (a nested function component creates a new component type per render).
    const statusIcon = isInProgress ? (
        <Spinner size='small' />
    ) : backup.isSuccessful ? (
        <Cloud width={18} height={18} className='text-green-400' fill='currentColor' />
    ) : (
        <Cloud width={18} height={18} className='text-red-400' fill='currentColor' />
    );

    const StatusBadge = () => {
        if (isInProgress) {
            return (
                <span className='inline-flex items-center bg-blue-500/20 border border-blue-500/30 py-0.5 px-2 rounded text-blue-300 text-xs font-medium'>
                    Running
                </span>
            );
        }
        if (!backup.isSuccessful) {
            return (
                <span className='inline-flex items-center bg-red-500/20 border border-red-500/30 py-0.5 px-2 rounded text-red-300 text-xs font-medium'>
                    Failed
                </span>
            );
        }
        return (
            <span className='inline-flex items-center bg-green-500/20 border border-green-500/30 py-0.5 px-2 rounded text-green-300 text-xs font-medium'>
                Success
            </span>
        );
    };

    const canShowMenu = !isInProgress && backup.isSuccessful;
    const rowRef = useRef<HTMLDivElement>(null);

    // Kebab click opens the row's ContextMenu at the cursor by dispatching a
    // synthetic contextmenu event on the row trigger.
    const openMenuFromButton = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const target = rowRef.current;
        if (!target) return;
        target.dispatchEvent(
            new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                view: window,
                button: 2,
                clientX: e.clientX,
                clientY: e.clientY,
            }),
        );
    };

    const rowInner = (
        <>
            <div
                className={`flex flex-col md:flex-row md:items-center w-full px-4 py-3 gap-3 md:gap-0 transition-colors ${
                    isInProgress ? 'bg-blue-500/[0.04]' : ''
                }`}
            >
                {/* Selection slot — wings backups don't yet support multi-select. Empty spacer to align with elytra rows. */}
                <div className='w-9 shrink-0 hidden md:block' aria-hidden />

                {/* Name + status icon + automatic/locked tags */}
                <div className='flex-1 min-w-0 pr-6 flex items-center gap-3'>
                    <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                        {statusIcon}
                    </div>
                    <div className='min-w-0 flex-1'>
                        <div className='flex items-center gap-2 min-w-0'>
                            <span className='text-sm font-medium text-zinc-100 truncate'>{backup.name}</span>
                            {backup.isAutomatic && (
                                <span className='shrink-0 text-[10px] text-blue-300 font-medium bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.5 rounded'>
                                    Auto
                                </span>
                            )}
                            {backup.isLocked && (
                                <span className='shrink-0 text-[10px] text-red-300 font-medium bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded'>
                                    Locked
                                </span>
                            )}
                            <span className='md:hidden shrink-0'>
                                <StatusBadge />
                            </span>
                        </div>
                        {isInProgress ? (
                            <p className='text-[11px] text-blue-300/80 truncate font-mono'>Backup in progress…</p>
                        ) : backup.checksum ? (
                            <p className='text-[11px] text-zinc-500 font-mono truncate'>{backup.checksum}</p>
                        ) : null}
                    </div>
                </div>

                {/* Status (md+) */}
                <div className='hidden md:block w-32 pr-6'>
                    <StatusBadge />
                </div>

                {/* Size (md+) */}
                <div className='hidden md:block w-28 pr-6 text-right'>
                    {backup.completedAt && backup.bytes ? (
                        <span className='text-sm text-zinc-300 font-medium'>{bytesToString(backup.bytes)}</span>
                    ) : (
                        <span className='text-sm text-zinc-600'>—</span>
                    )}
                </div>

                {/* Created (md+) */}
                <div className='hidden md:block w-52 pr-6 text-right'>
                    <span
                        className='text-xs text-zinc-300'
                        title={format(backup.createdAt, 'ddd, MMMM do, yyyy HH:mm:ss')}
                    >
                        {formatDistanceToNow(backup.createdAt, { includeSeconds: true, addSuffix: true })}
                    </span>
                </div>

                {/* Actions */}
                <div className='w-20 flex items-center justify-end gap-1 shrink-0'>
                    <Can action={['backup.download', 'backup.restore', 'backup.delete']} matchAny>
                        {canShowMenu && (
                            <button
                                type='button'
                                onClick={openMenuFromButton}
                                aria-label='Backup actions'
                                className='flex-none p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#ffffff15] transition-colors cursor-pointer'
                            >
                                <EllipsisVertical width={16} height={16} fill='currentColor' />
                            </button>
                        )}
                    </Can>
                </div>
            </div>

            {/* Edge-to-edge indeterminate strip — wings doesn't expose
                granular progress, so a pulsing segment loops in place. */}
            {isInProgress && (
                <div className='h-0.5 bg-[#ffffff08] overflow-hidden -mt-px relative'>
                    <div className='absolute inset-y-0 w-1/3 bg-gradient-to-r from-blue-500 to-cyan-400 animate-[pulse_1.5s_ease-in-out_infinite]' />
                </div>
            )}
        </>
    );

    const rowClass = 'border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff05] transition-colors';

    if (!canShowMenu) {
        return (
            <div ref={rowRef} className={rowClass}>
                {rowInner}
            </div>
        );
    }

    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>
                <div ref={rowRef} className={rowClass}>
                    {rowInner}
                </div>
            </ContextMenuTrigger>
            <BackupContextMenu backup={backup} />
        </ContextMenu>
    );
};

export default BackupItem;

// Modified by Crabodactyl.
import { Cloud, CloudArrowUpIn, EllipsisVertical } from '@gravity-ui/icons';
import { format, formatDistanceToNow } from 'date-fns';
import { useRef } from 'react';

import Can from '@/components/elements/Can';
import { Checkbox } from '@/components/elements/CheckboxNew';
import { ContextMenu, ContextMenuTrigger } from '@/components/elements/ContextMenu';
import Spinner from '@/components/elements/Spinner';

import { bytesToString } from '@/lib/formatters';

import useFlash from '@/plugins/useFlash';

import BackupContextMenu from './BackupContextMenu';

export interface UnifiedBackup {
    uuid: string;
    name: string;
    status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
    progress: number;
    message: string;
    isSuccessful?: boolean;
    isLocked: boolean;
    isAutomatic: boolean;
    checksum?: string;
    bytes?: number;
    createdAt: Date;
    completedAt?: Date | null;
    canRetry: boolean;
    canDelete: boolean;
    canDownload: boolean;
    canRestore: boolean;
    isLiveOnly: boolean;
    isDeletion?: boolean;
}

interface Props {
    backup: UnifiedBackup;
    isSelected?: boolean;
    onToggleSelect?: () => void;
    isSelectable?: boolean;
    retryBackup: (backupUuid: string) => Promise<void>;
}

const BackupItem = ({ backup, isSelected = false, onToggleSelect, isSelectable = false, retryBackup }: Props) => {
    const { addFlash, clearFlashes } = useFlash();
    const isActive = backup.status === 'running' || backup.status === 'pending';
    const showProgressBar = isActive || (backup.status === 'completed' && backup.isLiveOnly);

    const handleRetry = async () => {
        if (!backup.canRetry) return;

        try {
            clearFlashes('backup');
            await retryBackup(backup.uuid);
            addFlash({
                type: 'success',
                title: 'Success',
                key: 'backup',
                message: 'Backup is being retried.',
            });
        } catch (error) {
            addFlash({
                type: 'error',
                title: 'Error',
                key: 'backup',
                message: error instanceof Error ? error.message : 'Failed to retry backup.',
            });
        }
    };

    // Inlined as a value (not a nested component) so the Spinner's CSS
    // animation doesn't restart on every parent re-render. Defining this
    // as `() => ...` made StatusIcon a new component type each render,
    // which unmounts/remounts the spinner and visibly resets it.
    const statusIcon = isActive ? (
        <Spinner size='small' />
    ) : backup.status === 'completed' || backup.isSuccessful ? (
        <Cloud width={18} height={18} className='text-green-400' fill='currentColor' />
    ) : (
        <Cloud width={18} height={18} className='text-red-400' fill='currentColor' />
    );

    const StatusBadge = () => {
        switch (backup.status) {
            case 'failed':
                return (
                    <span className='inline-flex items-center bg-red-500/20 border border-red-500/30 py-0.5 px-2 rounded text-red-300 text-xs font-medium'>
                        Failed
                    </span>
                );
            case 'pending':
                return (
                    <span className='inline-flex items-center bg-yellow-500/20 border border-yellow-500/30 py-0.5 px-2 rounded text-yellow-300 text-xs font-medium'>
                        Pending
                    </span>
                );
            case 'running':
                return (
                    <span className='inline-flex items-center bg-blue-500/20 border border-blue-500/30 py-0.5 px-2 rounded text-blue-300 text-xs font-medium'>
                        Running
                    </span>
                );
            case 'cancelled':
                return (
                    <span className='inline-flex items-center bg-gray-500/20 border border-gray-500/30 py-0.5 px-2 rounded text-gray-300 text-xs font-medium'>
                        Cancelled
                    </span>
                );
            case 'completed':
                if (backup.isDeletion) return null;
                if (!backup.isSuccessful) return null;
                return (
                    <span className='inline-flex items-center bg-green-500/20 border border-green-500/30 py-0.5 px-2 rounded text-green-300 text-xs font-medium'>
                        Success
                    </span>
                );
            default:
                return null;
        }
    };

    // Any terminal, DB-backed backup gets the menu — including failed ones,
    // which must still expose Delete (there is no artifact, but the row and
    // any partial daemon state need to be removable). In-flight rows
    // (isActive) and live-only rows not yet persisted stay non-actionable.
    const canShowMenu = !isActive && !backup.isLiveOnly;
    const rowRef = useRef<HTMLDivElement>(null);

    // Kebab click opens the row's ContextMenu at the button's screen position
    // by dispatching a synthetic contextmenu event on the row trigger. Same
    // pattern the files tab uses so the menu always appears near the cursor.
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
            {/* Main row — subtle blue tint when an operation is in flight */}
            <div
                className={`flex flex-col md:flex-row md:items-center w-full px-4 py-3 gap-3 md:gap-0 transition-colors ${
                    isActive ? 'bg-blue-500/[0.04]' : ''
                }`}
            >
                {/* Selection checkbox slot — same width as the column-header spacer. */}
                <div className='w-9 shrink-0 hidden md:flex items-center'>
                    {isSelectable && onToggleSelect ? (
                        <Checkbox
                            checked={isSelected}
                            onCheckedChange={onToggleSelect}
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        />
                    ) : backup.isLocked && !isActive && !backup.isLiveOnly ? (
                        // Locked backups can't be bulk-deleted; show the box
                        // so the column doesn't look empty, but disable it
                        // with a tooltip explaining why.
                        <Checkbox
                            checked={false}
                            disabled
                            title='Locked backups cannot be bulk-deleted'
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        />
                    ) : null}
                </div>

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
                            {/* Mobile: status badge inline next to the name when the column is hidden */}
                            <span className='md:hidden shrink-0'>
                                <StatusBadge />
                            </span>
                        </div>
                        {isActive ? (
                            <p className='text-[11px] text-blue-300/80 truncate font-mono'>
                                {backup.progress != null && backup.progress > 0 ? `${backup.progress}% · ` : ''}
                                {backup.message || 'Processing…'}
                            </p>
                        ) : backup.checksum ? (
                            <p className='text-[11px] text-zinc-500 font-mono truncate'>{backup.checksum}</p>
                        ) : null}
                    </div>
                </div>

                {/* Status column (md+) */}
                <div className='hidden md:block w-32 pr-6'>
                    <StatusBadge />
                </div>

                {/* Size (md+) */}
                <div className='hidden md:block w-28 pr-6 text-right'>
                    {backup.bytes && backup.isSuccessful ? (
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
                    {backup.status === 'failed' && backup.canRetry && (
                        <Can action='backup.create'>
                            <button
                                onClick={handleRetry}
                                className='p-2 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400 hover:bg-blue-500/20 transition-colors'
                                title='Retry backup'
                            >
                                <CloudArrowUpIn width={16} height={16} />
                            </button>
                        </Can>
                    )}
                    {/* Failed backups only offer Rename/Delete (both gated by
                        backup.delete), so don't show the kebab to users who can
                        merely download/restore — they'd get an empty menu. */}
                    <Can
                        action={
                            backup.isSuccessful
                                ? ['backup.download', 'backup.restore', 'backup.delete']
                                : 'backup.delete'
                        }
                        matchAny
                    >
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

            {/* Edge-to-edge progress strip — sits on top of the row's bottom
                border so an active row reads like a loading bar instead of
                having an extra sub-row tacked on below it. */}
            {showProgressBar && (
                <div className='h-0.5 bg-[#ffffff08] overflow-hidden -mt-px'>
                    <div
                        className={`h-full transition-[width] duration-500 ease-out ${
                            backup.status === 'failed'
                                ? 'bg-red-500'
                                : backup.status === 'completed'
                                  ? 'bg-green-500'
                                  : 'bg-gradient-to-r from-blue-500 to-cyan-400'
                        }`}
                        style={{ width: `${backup.progress || 0}%` }}
                    />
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
            <BackupContextMenu
                backup={{
                    uuid: backup.uuid,
                    name: backup.name,
                    isSuccessful: backup.isSuccessful || false,
                    isLocked: backup.isLocked,
                    checksum: backup.checksum || '',
                    bytes: backup.bytes || 0,
                    createdAt: backup.createdAt,
                    completedAt: backup.completedAt,
                    canRetry: backup.canRetry,
                    jobStatus: backup.status,
                    jobProgress: backup.progress,
                    jobMessage: backup.message,
                    jobId: '',
                    jobError: null,
                    object: 'backup' as const,
                }}
            />
        </ContextMenu>
    );
};

export default BackupItem;

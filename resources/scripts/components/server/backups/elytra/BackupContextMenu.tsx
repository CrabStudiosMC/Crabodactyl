// Modified by Crabodactyl.
import {
    ArrowDownToLine,
    CloudArrowUpIn,
    Copy,
    CopyCheck,
    Pencil,
    Shield,
    TrashBin,
    TriangleExclamation,
} from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@/components/elements/ContextMenu';
import Spinner from '@/components/elements/Spinner';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import { Dialog } from '@/components/elements/dialog';

import http, { httpErrorToHuman } from '@/api/http';
import { getServerBackupDownloadUrl, getServerBackupStreamDownloadUrl } from '@/api/server/backups';
import { ServerBackup } from '@/api/server/types';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

import { canUseExperimentalBackupStream } from '../backupDownloadOptions';
import { cancelTrack, trackDelete } from '../deleteToastTracker';
import { useUnifiedBackups } from '../useUnifiedBackups';

interface Props {
    backup: Pick<ServerBackup, 'uuid' | 'name' | 'isSuccessful' | 'isLocked' | 'isRustic'>;
}

const BackupContextMenu = ({ backup }: Props) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const setServerFromState = ServerContext.useStoreActions((actions) => actions.server.setServerFromState);
    const [modal, setModal] = useState('');
    const [loading, setLoading] = useState(false);
    const [countdown, setCountdown] = useState(5);
    const [newName, setNewName] = useState(backup.name);
    const [deleteConfirm, setDeleteConfirm] = useState('');
    const [phraseCopied, setPhraseCopied] = useState(false);

    const DELETE_PHRASE = 'DELETE';
    const [restorePassword, setRestorePassword] = useState('');
    const [restoreTotpCode, setRestoreTotpCode] = useState('');
    const { clearFlashes, clearAndAddHttpError, addFlash } = useFlash();
    const { deleteBackup, restoreBackup, renameBackup, toggleBackupLock, refresh } = useUnifiedBackups();
    const hasTwoFactor = useStoreState((state: ApplicationStore) => state.user.data?.useTotp || false);

    const doDownload = async () => {
        setLoading(true);
        clearFlashes('backups');

        try {
            const url = await getServerBackupDownloadUrl(uuid, backup.uuid);

            toast.info('Downloading backup...');

            // The established path reconstructs the snapshot into Elytra's
            // disk-backed staging area, then tar/gzips that tree to the browser.
            // A direct navigation keeps the response out of Panel/browser JS.
            window.location.assign(url);
        } catch (error) {
            clearAndAddHttpError({ key: 'backups', error });
        } finally {
            setLoading(false);
        }
    };

    const doStreamDownload = async () => {
        setLoading(true);
        clearFlashes('backups');

        try {
            const url = await getServerBackupStreamDownloadUrl(uuid, backup.uuid);

            toast.info('Starting experimental backup stream...');

            // A top-level navigation lets the browser consume Elytra's response
            // as a download while Rustic builds it. Axios/fetch + Blob would
            // buffer the entire archive in browser memory before saving it.
            window.location.assign(url);
        } catch (error) {
            clearAndAddHttpError({ key: 'backups', error });
        } finally {
            setLoading(false);
        }
    };

    const doDeletion = async () => {
        if (deleteConfirm.trim() !== DELETE_PHRASE) {
            toast.error(`Type ${DELETE_PHRASE} to confirm.`);
            return;
        }

        setLoading(true);

        const toastId = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>Deleting {backup.name}…</span>
            </span>,
            { icon: <span aria-hidden /> },
        );
        trackDelete(backup.uuid, toastId, backup.name);

        try {
            await http.delete(`/api/client/servers/elytra/${uuid}/backups/${backup.uuid}`);

            setLoading(false);
            setModal('');
            setDeleteConfirm('');

            // Don't refresh() here — the panel HTTP returns immediately after
            // queuing the Elytra job, before the backup row is actually deleted.
            // The websocket completion handler in BackupContainer does an
            // optimistic mutate() to remove the row; refreshing here races with
            // that and can revive the row if Elytra finishes faster than the
            // refetch round-trip. The toast also updates via the WS tracker.
        } catch (error) {
            // HTTP rejected — surface error and clear the tracker so the
            // websocket handler doesn't try to claim this toast later.
            cancelTrack(backup.uuid);
            const message = httpErrorToHuman(error) || 'Failed to delete backup';
            toast.error(message, { id: toastId });
            setLoading(false);
        }
    };

    const copyDeletePhrase = async () => {
        try {
            await navigator.clipboard.writeText(DELETE_PHRASE);
            setPhraseCopied(true);
            setTimeout(() => setPhraseCopied(false), 1500);
        } catch {
            toast.error('Failed to copy to clipboard.');
        }
    };

    const doRestorationAction = async () => {
        if (!restorePassword) {
            addFlash({
                key: 'backup:restore',
                type: 'error',
                message: 'Password is required to restore this backup.',
            });
            return;
        }

        if (hasTwoFactor && !restoreTotpCode) {
            addFlash({
                key: 'backup:restore',
                type: 'error',
                message: 'Two-factor authentication code is required.',
            });
            return;
        }

        setLoading(true);
        clearFlashes('backup:restore');

        try {
            await http.post(`/api/client/servers/elytra/${uuid}/backups/${backup.uuid}/restore`, {
                password: restorePassword,
                truncate_directory: true,
                ...(hasTwoFactor ? { totp_code: restoreTotpCode } : {}),
            });

            // Set server status to restoring
            setServerFromState((s) => ({
                ...s,
                status: 'restoring_backup',
            }));

            setLoading(false);
            setModal('');
            setRestorePassword('');
            setRestoreTotpCode('');
        } catch (error) {
            clearAndAddHttpError({ key: 'backup:restore', error });
            setLoading(false);
        }
    };

    const onLockToggle = async () => {
        if (backup.isLocked && modal !== 'unlock') {
            return setModal('unlock');
        }

        try {
            await toggleBackupLock(backup.uuid);
            setModal('');
        } catch (error) {
            alert(httpErrorToHuman(error));
        }
    };

    const doRename = async () => {
        setLoading(true);
        clearFlashes('backups');

        try {
            await renameBackup(backup.uuid, newName.trim());
            setLoading(false);
            setModal('');
        } catch (error) {
            clearAndAddHttpError({ key: 'backups', error });
            setLoading(false);
            setModal('');
        }
    };

    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (modal === 'restore' && countdown > 0) {
            interval = setInterval(() => {
                setCountdown((prev) => prev - 1);
            }, 1000);
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [modal, countdown]);

    useEffect(() => {
        if (modal === 'restore') {
            setCountdown(5);
        }
    }, [modal]);

    useEffect(() => {
        if (modal === 'rename') {
            setNewName(backup.name);
        }
    }, [modal, backup.name]);

    return (
        <>
            <Dialog open={modal === 'rename'} onClose={() => setModal('')} title='Rename Backup'>
                <div className='space-y-4'>
                    <div>
                        <label className='block text-sm font-medium text-zinc-200 mb-2'>Backup Name</label>
                        <input
                            type='text'
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            className='w-full px-3 py-2 bg-zinc-800 border border-zinc-600 rounded-lg text-zinc-100 placeholder-zinc-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500'
                            placeholder='Enter backup name...'
                            maxLength={191}
                        />
                    </div>
                </div>

                <Dialog.Footer>
                    <ActionButton onClick={() => setModal('')} variant='secondary'>
                        Cancel
                    </ActionButton>
                    <ActionButton
                        onClick={doRename}
                        variant='primary'
                        disabled={!newName.trim() || newName.trim() === backup.name}
                    >
                        Rename Backup
                    </ActionButton>
                </Dialog.Footer>
            </Dialog>
            <Dialog.Confirm
                open={modal === 'unlock'}
                onClose={() => setModal('')}
                title={`Unlock "${backup.name}"`}
                onConfirmed={onLockToggle}
            >
                This backup will no longer be protected from automated or accidental deletions.
            </Dialog.Confirm>
            <Dialog
                open={modal === 'restore'}
                onClose={() => {
                    setModal('');
                    setRestorePassword('');
                    setRestoreTotpCode('');
                }}
                title='Restore Backup'
            >
                <FlashMessageRender byKey={'backup:restore'} />
                <div className='space-y-4'>
                    <div className='space-y-2'>
                        <p className='text-sm font-medium text-zinc-200'>&quot;{backup.name}&quot;</p>
                        <p className='text-sm text-zinc-400'>
                            Your server will be stopped during the restoration process. You will not be able to control
                            the power state, access the file manager, or create additional backups until completed.
                        </p>
                    </div>

                    <div className='p-4 bg-red-500/10 border border-red-500/20 rounded-lg'>
                        <div className='flex items-start space-x-3'>
                            <TriangleExclamation
                                width={22}
                                height={22}
                                fill='currentColor'
                                className=' text-red-400 flex-shrink-0 mt-0.5'
                            />
                            <div className='space-y-1'>
                                <h4 className='text-sm text-red-200 font-medium'>
                                    Destructive Action - Complete Server Restore
                                </h4>
                                <p className='text-xs text-red-300'>
                                    All current server files will be deleted and replaced with the backup data. The
                                    server&apos;s egg, startup command, image, and variables are not changed. This
                                    action cannot be undone.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className='space-y-3'>
                        <div>
                            <label htmlFor='restore-password' className='block text-sm font-medium text-zinc-300 mb-1'>
                                Password
                            </label>
                            <input
                                id='restore-password'
                                type='password'
                                className='w-full px-4 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 focus:border-brand'
                                placeholder='Enter your password'
                                value={restorePassword}
                                onChange={(e) => setRestorePassword(e.target.value)}
                                disabled={loading}
                            />
                        </div>

                        {hasTwoFactor && (
                            <div>
                                <label htmlFor='restore-totp' className='block text-sm font-medium text-zinc-300 mb-1'>
                                    Two-Factor Authentication Code
                                </label>
                                <input
                                    id='restore-totp'
                                    type='text'
                                    className='w-full px-4 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 focus:border-brand'
                                    placeholder='6-digit code'
                                    maxLength={6}
                                    value={restoreTotpCode}
                                    onChange={(e) => setRestoreTotpCode(e.target.value.replace(/[^0-9]/g, ''))}
                                    disabled={loading}
                                />
                            </div>
                        )}
                    </div>
                </div>

                <Dialog.Footer>
                    <ActionButton
                        onClick={() => {
                            setModal('');
                            setRestorePassword('');
                            setRestoreTotpCode('');
                        }}
                        variant='secondary'
                        disabled={loading}
                    >
                        Cancel
                    </ActionButton>
                    <ActionButton
                        onClick={() => doRestorationAction()}
                        variant='danger'
                        disabled={countdown > 0 || loading}
                    >
                        {loading && <Spinner size='small' isWhite />}
                        {loading
                            ? 'Restoring...'
                            : countdown > 0
                              ? `Delete All & Restore (${countdown}s)`
                              : 'Delete All & Restore Backup'}
                    </ActionButton>
                </Dialog.Footer>
            </Dialog>
            <Dialog
                open={modal === 'delete'}
                onClose={() => {
                    setModal('');
                    setDeleteConfirm('');
                }}
                title={`Delete "${backup.name}"`}
            >
                <div className='space-y-4'>
                    <p className='text-sm text-zinc-300'>
                        This permanently deletes the backup and its snapshot. There is no undo.
                    </p>

                    <div className='space-y-1.5'>
                        <label htmlFor='delete-confirm' className='block text-xs text-zinc-400'>
                            Type{' '}
                            <button
                                type='button'
                                onClick={copyDeletePhrase}
                                title={phraseCopied ? 'Copied' : 'Click to copy'}
                                className='inline-flex items-center gap-1.5 align-middle px-2 py-0.5 rounded-md border border-zinc-600 bg-[#ffffff0d] hover:bg-[#ffffff14] hover:border-zinc-400 transition-colors font-mono text-orange-300 text-xs cursor-pointer'
                            >
                                <code>{DELETE_PHRASE}</code>
                                {phraseCopied ? (
                                    <CopyCheck width={12} height={12} fill='currentColor' />
                                ) : (
                                    <Copy width={12} height={12} fill='currentColor' className='opacity-60' />
                                )}
                            </button>{' '}
                            to confirm
                        </label>
                        <input
                            id='delete-confirm'
                            type='text'
                            autoComplete='off'
                            spellCheck={false}
                            autoFocus
                            className='w-full px-3 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 focus:border-brand font-mono'
                            value={deleteConfirm}
                            onChange={(e) => setDeleteConfirm(e.target.value)}
                            disabled={loading}
                        />
                    </div>
                </div>

                <Dialog.Footer>
                    <ActionButton
                        variant='secondary'
                        onClick={() => {
                            setModal('');
                            setDeleteConfirm('');
                        }}
                        disabled={loading}
                    >
                        Cancel
                    </ActionButton>
                    <ActionButton
                        variant='danger'
                        onClick={doDeletion}
                        disabled={loading || deleteConfirm.trim() !== DELETE_PHRASE}
                    >
                        {loading && <Spinner size='small' isWhite />}
                        {loading ? 'Deleting…' : 'Delete backup'}
                    </ActionButton>
                </Dialog.Footer>
            </Dialog>
            <SpinnerOverlay visible={loading} fixed />
            {/* Download/Restore only make sense when a snapshot artifact exists
                (isSuccessful). Lock/Unlock is a plain DB flag, so it stays
                available on failed backups too — otherwise a locked+failed
                backup could be neither unlocked nor deleted. Failed backups
                still get Rename and Delete so the dead row can be cleaned up. */}
            <ContextMenuContent>
                {backup.isSuccessful && (
                    <>
                        <Can action={'backup.download'}>
                            <ContextMenuItem onClick={doDownload} className='cursor-pointer'>
                                <ArrowDownToLine width={16} height={16} className='mr-2' fill='currentColor' />
                                Download
                            </ContextMenuItem>
                            {canUseExperimentalBackupStream(backup) && (
                                <ContextMenuItem onClick={doStreamDownload} className='cursor-pointer'>
                                    <ArrowDownToLine width={16} height={16} className='mr-2' fill='currentColor' />
                                    Stream download (Experimental)
                                </ContextMenuItem>
                            )}
                        </Can>
                        <Can action={'backup.restore'}>
                            <ContextMenuItem onClick={() => setModal('restore')} className='cursor-pointer'>
                                <CloudArrowUpIn width={16} height={16} className='mr-2' fill='currentColor' />
                                Restore
                            </ContextMenuItem>
                        </Can>
                    </>
                )}
                <Can action={'backup.delete'}>
                    {backup.isSuccessful && <ContextMenuSeparator />}
                    <ContextMenuItem onClick={() => setModal('rename')} className='cursor-pointer'>
                        <Pencil width={16} height={16} className='mr-2' fill='currentColor' />
                        Rename
                    </ContextMenuItem>
                    <ContextMenuItem onClick={onLockToggle} className='cursor-pointer'>
                        <Shield width={16} height={16} className='mr-2' fill='currentColor' />
                        {backup.isLocked ? 'Unlock' : 'Lock'}
                    </ContextMenuItem>
                    {!backup.isLocked && (
                        <>
                            <ContextMenuSeparator />
                            <ContextMenuItem
                                onClick={() => setModal('delete')}
                                className='cursor-pointer text-red-400 focus:text-red-300'
                            >
                                <TrashBin width={16} height={16} className='mr-2' fill='currentColor' />
                                Delete
                            </ContextMenuItem>
                        </>
                    )}
                </Can>
            </ContextMenuContent>
        </>
    );
};

export default BackupContextMenu;

// Modified by Crabodactyl.
import { Copy, CopyCheck, Database, Eye, Key, TrashBin } from '@gravity-ui/icons';
import { differenceInHours, format, formatDistanceToNow } from 'date-fns';
import { useState } from 'react';
import styled from 'styled-components';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import CopyOnClick from '@/components/elements/CopyOnClick';
import Input from '@/components/elements/Input';
import Modal from '@/components/elements/Modal';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';
import RotatePasswordButton from '@/components/server/databases/RotatePasswordButton';

import { httpErrorToHuman } from '@/api/http';
import deleteServerDatabase from '@/api/server/databases/deleteServerDatabase';
import { ServerDatabase } from '@/api/server/databases/getServerDatabases';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

const Label = styled.label`
    display: inline-block;
    color: #ffffff77;
    font-size: 0.875rem;
    padding-bottom: 0.5rem;
`;

interface Props {
    database: ServerDatabase;
}

const DatabaseRow = ({ database }: Props) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const { addError, clearFlashes } = useFlash();
    const [visible, setVisible] = useState(false);
    const [connectionVisible, setConnectionVisible] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState('');
    const [phraseCopied, setPhraseCopied] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const appendDatabase = ServerContext.useStoreActions((actions) => actions.databases.appendDatabase);
    const removeDatabase = ServerContext.useStoreActions((actions) => actions.databases.removeDatabase);

    const jdbcConnectionString =
        database.driver === 'pgsql'
            ? `jdbc:postgresql://${database.connectionString}/${database.name}?user=${encodeURIComponent(database.username)}${database.password ? `&password=${encodeURIComponent(database.password)}` : ''}`
            : `jdbc:mysql://${database.username}${database.password ? `:${encodeURIComponent(database.password)}` : ''}@${database.connectionString}/${database.name}`;

    const driverLabel = database.driver === 'pgsql' ? 'PostgreSQL' : 'MySQL';

    const closeDeleteDialog = () => {
        setVisible(false);
        setDeleteConfirm('');
    };

    const copyDeletePhrase = async () => {
        try {
            await navigator.clipboard.writeText(database.name);
            setPhraseCopied(true);
            setTimeout(() => setPhraseCopied(false), 1500);
        } catch {
            /* ignore */
        }
    };

    const doDeletion = () => {
        if (deleteConfirm.trim() !== database.name) return;
        clearFlashes();
        setDeleting(true);
        deleteServerDatabase(uuid, database.id)
            .then(() => {
                closeDeleteDialog();
                setTimeout(() => removeDatabase(database.id), 150);
            })
            .catch((error) => {
                console.error(error);
                addError({
                    key: 'database:delete',
                    message: httpErrorToHuman(error),
                });
            })
            .finally(() => setDeleting(false));
    };

    return (
        <>
            <Dialog open={visible} onClose={closeDeleteDialog} title={`Delete "${database.name}"`}>
                <FlashMessageRender byKey={'database:delete'} />
                <div className='space-y-4'>
                    <p className='text-sm text-zinc-300'>
                        This permanently deletes the database and all its data. There is no undo.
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
                                <code>{database.name}</code>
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
                            disabled={deleting}
                        />
                    </div>
                </div>

                <Dialog.Footer>
                    <ActionButton variant='secondary' onClick={closeDeleteDialog} disabled={deleting}>
                        Cancel
                    </ActionButton>
                    <ActionButton
                        variant='danger'
                        onClick={doDeletion}
                        disabled={deleting || deleteConfirm.trim() !== database.name}
                    >
                        {deleting && <Spinner size='small' isWhite />}
                        {deleting ? 'Deleting…' : 'Delete database'}
                    </ActionButton>
                </Dialog.Footer>
            </Dialog>

            <Modal
                visible={connectionVisible}
                title='Database connection details'
                closeButton={true}
                onDismissed={() => setConnectionVisible(false)}
            >
                <FlashMessageRender byKey={'database-connection-modal'} />
                <div className='flex flex-col min-w-full gap-4'>
                    <div className='grid gap-4 sm:grid-cols-2 min-w-full'>
                        <div className='flex flex-col'>
                            <Label>Endpoint</Label>
                            <CopyOnClick text={database.connectionString}>
                                <Input type={'text'} readOnly value={database.connectionString} />
                            </CopyOnClick>
                        </div>
                        <div className='flex flex-col'>
                            <Label>Connections from</Label>
                            <CopyOnClick text={database.allowConnectionsFrom}>
                                <Input type={'text'} readOnly value={database.allowConnectionsFrom} />
                            </CopyOnClick>
                        </div>
                        <div className='flex flex-col'>
                            <Label>Username</Label>
                            <CopyOnClick text={database.username}>
                                <Input type={'text'} readOnly value={database.username} />
                            </CopyOnClick>
                        </div>
                        <Can action={'database.view_password'}>
                            <div className='flex flex-col'>
                                <Label>Password</Label>
                                <div className='flex flex-row min-w-full gap-2'>
                                    <CopyOnClick text={database.password} showInNotification={false}>
                                        <Input
                                            type={'password'}
                                            readOnly
                                            value={database.password}
                                            className='flex-auto'
                                        />
                                    </CopyOnClick>
                                    <Can action={'database.update'}>
                                        <RotatePasswordButton databaseId={database.id} onUpdate={appendDatabase} />
                                    </Can>
                                </div>
                            </div>
                        </Can>
                    </div>
                    <div className='flex flex-col'>
                        <div className='flex flex-row gap-2 align-middle items-center'>
                            <Label>JDBC Connection String</Label>
                        </div>
                        <CopyOnClick text={jdbcConnectionString} showInNotification={false}>
                            <Input type={'password'} readOnly value={jdbcConnectionString} />
                        </CopyOnClick>
                    </div>
                </div>
            </Modal>

            <div className='flex md:items-center w-full px-4 py-3 border-b border-[#ffffff08] hover:bg-[#ffffff05] transition-colors flex-col md:flex-row gap-3 md:gap-0 last:border-b-0'>
                {/* Name (always shown) */}
                <div className='flex-1 min-w-0 flex items-center gap-3 pr-6'>
                    <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                        <Database fill='currentColor' className='text-zinc-400 w-3.5 h-3.5' />
                    </div>
                    <CopyOnClick text={database.name}>
                        <span className='font-mono text-sm text-zinc-100 truncate'>{database.name}</span>
                    </CopyOnClick>
                    {/* Type badge inline on mobile, where the dedicated column is hidden */}
                    <span
                        className={`shrink-0 md:hidden text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                            database.driver === 'pgsql'
                                ? 'bg-blue-500/10 border-blue-500/20 text-blue-300'
                                : 'bg-[#ffffff08] border-[#ffffff20] text-zinc-300'
                        }`}
                    >
                        {driverLabel}
                    </span>
                </div>

                {/* Type column (md+) */}
                <div className='w-44 pr-6 hidden md:block'>
                    <span
                        className={`text-xs font-medium px-2 py-0.5 rounded border ${
                            database.driver === 'pgsql'
                                ? 'bg-blue-500/10 border-blue-500/20 text-blue-300'
                                : 'bg-[#ffffff08] border-[#ffffff20] text-zinc-300'
                        }`}
                    >
                        {driverLabel}
                    </span>
                </div>

                {/* Endpoint (lg+) */}
                <div className='w-72 pr-6 hidden lg:block min-w-0'>
                    <CopyOnClick text={database.connectionString}>
                        <span className='block font-mono text-xs text-zinc-300 truncate'>
                            {database.connectionString}
                        </span>
                    </CopyOnClick>
                </div>

                {/* Username (lg+) */}
                <div className='w-40 pr-6 hidden lg:block min-w-0'>
                    <CopyOnClick text={database.username}>
                        <span className='block font-mono text-xs text-zinc-300 truncate'>{database.username}</span>
                    </CopyOnClick>
                </div>

                {/* Connections from (xl+) — pgsql ignores it (host access lives in pg_hba.conf) */}
                <div className='w-44 pr-6 hidden xl:block text-xs text-zinc-300 font-mono text-right'>
                    {database.driver === 'pgsql' ? (
                        <span className='text-zinc-500 italic font-sans'>n/a</span>
                    ) : (
                        <CopyOnClick text={database.allowConnectionsFrom}>
                            <span className='block truncate'>{database.allowConnectionsFrom}</span>
                        </CopyOnClick>
                    )}
                </div>

                {/* Created at (md+) */}
                <div
                    className='w-44 pr-14 hidden md:block text-xs text-zinc-300 text-right'
                    title={database.createdAt?.toString() ?? ''}
                >
                    {database.createdAt
                        ? Math.abs(differenceInHours(database.createdAt, new Date())) > 48
                            ? format(database.createdAt, 'MMM do, yyyy')
                            : formatDistanceToNow(database.createdAt, { addSuffix: true })
                        : '—'}
                </div>

                {/* Mobile-only labelled rows */}
                <div className='md:hidden text-xs text-zinc-400 font-mono space-y-1'>
                    <div className='flex items-center gap-2'>
                        <span className='text-zinc-500 uppercase tracking-wide text-[10px] w-16'>Endpoint</span>
                        <CopyOnClick text={database.connectionString}>
                            <span className='truncate'>{database.connectionString}</span>
                        </CopyOnClick>
                    </div>
                    <div className='flex items-center gap-2'>
                        <span className='text-zinc-500 uppercase tracking-wide text-[10px] w-16'>Username</span>
                        <CopyOnClick text={database.username}>
                            <span className='truncate'>{database.username}</span>
                        </CopyOnClick>
                    </div>
                </div>

                {/* Actions */}
                <div className='w-28 flex items-center justify-end gap-1'>
                    {database.password && (
                        <Can action='database.view_password'>
                            <CopyOnClick text={database.password} showInNotification={false}>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    aria-label='Copy password'
                                    title='Copy password'
                                    className='p-2'
                                >
                                    <Key fill='currentColor' className='w-4 h-4' />
                                </ActionButton>
                            </CopyOnClick>
                        </Can>
                    )}
                    <ActionButton
                        variant='secondary'
                        size='sm'
                        onClick={() => setConnectionVisible(true)}
                        aria-label='Connection details'
                        title='Details'
                        className='p-2'
                    >
                        <Eye fill='currentColor' className='w-4 h-4' />
                    </ActionButton>
                    <Can action={'database.delete'}>
                        <ActionButton
                            variant='danger'
                            size='sm'
                            onClick={() => setVisible(true)}
                            aria-label='Delete database'
                            title='Delete'
                            className='p-2'
                        >
                            <TrashBin fill='currentColor' className='w-4 h-4' />
                        </ActionButton>
                    </Can>
                </div>
            </div>
        </>
    );
};

export default DatabaseRow;

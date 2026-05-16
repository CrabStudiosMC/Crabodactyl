// Modified by Crabodactyl.
import { Database, Eye, Key, TrashBin } from '@gravity-ui/icons';
import { differenceInHours, format, formatDistanceToNow } from 'date-fns';
import { Form, Formik, FormikHelpers } from 'formik';
import { useState } from 'react';
import styled from 'styled-components';
import { object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import CopyOnClick from '@/components/elements/CopyOnClick';
import Field from '@/components/elements/Field';
import Input from '@/components/elements/Input';
import Modal from '@/components/elements/Modal';
import Spinner from '@/components/elements/Spinner';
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

    const appendDatabase = ServerContext.useStoreActions((actions) => actions.databases.appendDatabase);
    const removeDatabase = ServerContext.useStoreActions((actions) => actions.databases.removeDatabase);

    const jdbcConnectionString =
        database.driver === 'pgsql'
            ? `jdbc:postgresql://${database.connectionString}/${database.name}?user=${encodeURIComponent(database.username)}${database.password ? `&password=${encodeURIComponent(database.password)}` : ''}`
            : `jdbc:mysql://${database.username}${database.password ? `:${encodeURIComponent(database.password)}` : ''}@${database.connectionString}/${database.name}`;

    const driverLabel = database.driver === 'pgsql' ? 'PostgreSQL' : 'MySQL';

    const schema = object().shape({
        confirm: string()
            .required('The database name must be provided.')
            .oneOf([database.name.split('_', 2)[1] || '', database.name], 'The database name must be provided.'),
    });

    const submit = (_: { confirm: string }, { setSubmitting, resetForm }: FormikHelpers<{ confirm: string }>) => {
        clearFlashes();
        deleteServerDatabase(uuid, database.id)
            .then(() => {
                resetForm();
                setVisible(false);
                setTimeout(() => removeDatabase(database.id), 150);
                setSubmitting(false);
            })
            .catch((error) => {
                resetForm();
                console.error(error);
                setSubmitting(false);
                addError({
                    key: 'database:delete',
                    message: httpErrorToHuman(error),
                });
            });
    };

    return (
        <>
            <Formik onSubmit={submit} initialValues={{ confirm: '' }} validationSchema={schema} isInitialValid={false}>
                {({ isSubmitting, isValid, resetForm }) => (
                    <Modal
                        visible={visible}
                        dismissable={!isSubmitting}
                        showSpinnerOverlay={isSubmitting}
                        onDismissed={() => {
                            setVisible(false);
                            resetForm();
                        }}
                        title='Confirm database deletion'
                    >
                        <FlashMessageRender byKey={'database:delete'} />
                        <div className='flex flex-col'>
                            <p>
                                Deleting a database is a permanent action, it cannot be undone. This will permanently
                                delete the <strong>{database.name}</strong> database and remove all its data.
                            </p>
                            <Form className='mt-6'>
                                <Field
                                    type={'text'}
                                    id={'confirm_name'}
                                    name={'confirm'}
                                    label={'Confirm Database Name'}
                                    description={'Enter the database name to confirm deletion.'}
                                />
                                <ActionButton
                                    variant='danger'
                                    type={'submit'}
                                    className='min-w-full my-6'
                                    disabled={!isValid || isSubmitting}
                                >
                                    {isSubmitting && <Spinner size='small' />}
                                    {isSubmitting ? 'Deleting...' : 'Delete Database'}
                                </ActionButton>
                            </Form>
                        </div>
                    </Modal>
                )}
            </Formik>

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
                <div className='md:w-64 flex-1 md:flex-none min-w-0 flex items-center gap-3 pr-6'>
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
                <div className='w-28 pr-6 hidden md:block'>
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

                {/* Endpoint */}
                <div className='flex-1 min-w-0 pr-6 hidden md:block'>
                    <CopyOnClick text={database.connectionString}>
                        <span className='block font-mono text-xs text-zinc-300 truncate'>
                            {database.connectionString}
                        </span>
                    </CopyOnClick>
                </div>

                {/* Username (md+) */}
                <div className='w-44 pr-6 hidden md:block'>
                    <CopyOnClick text={database.username}>
                        <span className='block font-mono text-xs text-zinc-300 truncate'>{database.username}</span>
                    </CopyOnClick>
                </div>

                {/* Connections from (xl+) — postgres ignores it (host access
                    lives in pg_hba.conf), so we render "—" rather than `%` to
                    avoid implying a SQL-level filter that doesn't exist. */}
                <div className='w-48 pr-6 hidden xl:block text-xs text-zinc-300 font-mono'>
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
                    className='w-36 pr-6 hidden md:block text-xs text-zinc-300'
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
                <div className='w-32 flex items-center justify-end gap-1'>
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

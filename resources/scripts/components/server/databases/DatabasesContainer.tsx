// Modified by Crabodactyl.
import { Database } from '@gravity-ui/icons';
import { Form, Formik, FormikHelpers } from 'formik';
import { For } from 'million/react';
import { useEffect, useMemo, useState } from 'react';
import { object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import Field from '@/components/elements/Field';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import Modal from '@/components/elements/Modal';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import DatabaseRow from '@/components/server/databases/DatabaseRow';

import { httpErrorToHuman } from '@/api/http';
import createServerDatabase from '@/api/server/databases/createServerDatabase';
import getEligibleDrivers from '@/api/server/databases/getEligibleDrivers';
import getServerDatabases, { DatabaseDriver } from '@/api/server/databases/getServerDatabases';

import { ServerContext } from '@/state/server';

import { useDeepMemoize } from '@/plugins/useDeepMemoize';
import useFlash from '@/plugins/useFlash';

interface DatabaseValues {
    databaseName: string;
    connectionsFrom: string;
    driver: DatabaseDriver;
}

const databaseSchema = object().shape({
    databaseName: string()
        .required('A database name must be provided.')
        .min(3, 'Database name must be at least 3 characters.')
        .max(48, 'Database name must not exceed 48 characters.')
        .matches(
            /^[\w\-.]{3,48}$/,
            'Database name should only contain alphanumeric characters, underscores, dashes, and/or periods.',
        ),
    connectionsFrom: string().matches(/^[\w\-/.%:]+$/, 'A valid host address must be provided.'),
    driver: string().oneOf(['mysql', 'pgsql']).required(),
});

const driverLabel = (driver: DatabaseDriver): string => (driver === 'pgsql' ? 'PostgreSQL' : 'MySQL / MariaDB');

const DatabasesContainer = () => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const databaseLimit = ServerContext.useStoreState((state) => state.server.data!.featureLimits.databases);

    const { addError, clearFlashes } = useFlash();
    const [loading, setLoading] = useState(true);
    const [createModalVisible, setCreateModalVisible] = useState(false);
    const [eligibleDrivers, setEligibleDrivers] = useState<DatabaseDriver[]>([]);

    const databases = useDeepMemoize(ServerContext.useStoreState((state) => state.databases.data));
    const setDatabases = ServerContext.useStoreActions((state) => state.databases.setDatabases);
    const appendDatabase = ServerContext.useStoreActions((actions) => actions.databases.appendDatabase);

    // Prefer mysql when it's available so the picker default matches the API default.
    const defaultDriver: DatabaseDriver = useMemo(
        () => (eligibleDrivers.includes('mysql') ? 'mysql' : (eligibleDrivers[0] ?? 'mysql')),
        [eligibleDrivers],
    );

    const submitDatabase = (values: DatabaseValues, { setSubmitting, resetForm }: FormikHelpers<DatabaseValues>) => {
        clearFlashes('database:create');
        createServerDatabase(uuid, {
            databaseName: values.databaseName,
            // Postgres can't enforce per-user host restrictions at the SQL level, so the
            // value is irrelevant there. Persist '%' to match how MySQL hosts default.
            connectionsFrom: values.driver === 'pgsql' ? '%' : values.connectionsFrom || '%',
            driver: values.driver,
        })
            .then((database) => {
                resetForm();
                appendDatabase(database);
                setSubmitting(false);
                setCreateModalVisible(false);
            })
            .catch((error) => {
                addError({ key: 'database:create', message: httpErrorToHuman(error) });
                setSubmitting(false);
            });
    };

    useEffect(() => {
        setLoading(!databases.length);
        clearFlashes('databases');

        getServerDatabases(uuid)
            .then((databases) => setDatabases(databases))
            .catch((error) => {
                console.error(error);
                addError({ key: 'databases', message: httpErrorToHuman(error) });
            })
            .then(() => setLoading(false));

        getEligibleDrivers(uuid)
            .then((drivers) => setEligibleDrivers(drivers.length ? drivers : ['mysql']))
            .catch((error) => console.error(error));
    }, []);

    return (
        <ServerContentBlock className='p-0!' title={'Databases'}>
            <FlashMessageRender byKey={'databases'} />
            <div className='px-2 sm:px-14 pt-2 sm:pt-14'>
                <MainPageHeader
                    direction='column'
                    title={'Databases'}
                    titleChildren={
                        <Can action={'database.create'}>
                            <div className='flex flex-col sm:flex-row items-center justify-end gap-4'>
                                {databaseLimit === null && (
                                    <p className='text-sm text-zinc-300 text-center sm:text-right'>
                                        {databases.length} databases (unlimited)
                                    </p>
                                )}
                                {databaseLimit > 0 && (
                                    <p className='text-sm text-zinc-300 text-center sm:text-right'>
                                        {databases.length} of {databaseLimit} databases
                                    </p>
                                )}
                                {databaseLimit === 0 && (
                                    <p className='text-sm text-red-400 text-center sm:text-right'>Databases disabled</p>
                                )}
                                {(databaseLimit === null ||
                                    (databaseLimit > 0 && databaseLimit !== databases.length)) && (
                                    <ActionButton variant='primary' onClick={() => setCreateModalVisible(true)}>
                                        New Database
                                    </ActionButton>
                                )}
                            </div>
                        </Can>
                    }
                >
                    <p className='text-sm text-neutral-400 leading-relaxed'>
                        Create and manage databases for your server. Configure access, manage users, and view connection
                        details.
                    </p>
                </MainPageHeader>
            </div>

            <Formik
                onSubmit={submitDatabase}
                enableReinitialize
                initialValues={{ databaseName: '', connectionsFrom: '', driver: defaultDriver }}
                validationSchema={databaseSchema}
            >
                {({ isSubmitting, resetForm, values, setFieldValue }) => (
                    <Modal
                        visible={createModalVisible}
                        dismissable={!isSubmitting}
                        showSpinnerOverlay={isSubmitting}
                        onDismissed={() => {
                            resetForm();
                            setCreateModalVisible(false);
                        }}
                        title='Create new database'
                    >
                        <div className='flex flex-col'>
                            <FlashMessageRender byKey={'database:create'} />
                            <Form>
                                {eligibleDrivers.length > 1 && (
                                    <div className='mb-6'>
                                        <label className='block text-sm text-zinc-300 mb-2'>Database Type</label>
                                        <div className='relative flex p-1 bg-[#ffffff08] rounded-md'>
                                            <span
                                                aria-hidden
                                                className='absolute top-1 bottom-1 rounded-md bg-[#ffffff15] pointer-events-none'
                                                style={{
                                                    width: `calc(${100 / eligibleDrivers.length}% - 4px)`,
                                                    left: `calc(${(eligibleDrivers.indexOf(values.driver) * 100) / eligibleDrivers.length}% + 4px)`,
                                                    transition: 'left 260ms cubic-bezier(0.34, 1.4, 0.64, 1)',
                                                }}
                                            />
                                            {eligibleDrivers.map((d) => (
                                                <button
                                                    key={d}
                                                    type='button'
                                                    onClick={() => setFieldValue('driver', d)}
                                                    className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
                                                        values.driver === d
                                                            ? 'text-white'
                                                            : 'text-zinc-400 hover:text-zinc-100'
                                                    }`}
                                                >
                                                    {driverLabel(d)}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <Field
                                    type={'string'}
                                    id={'database_name'}
                                    name={'databaseName'}
                                    label={'Database Name'}
                                    description={'A descriptive name for your database instance.'}
                                />
                                {values.driver === 'pgsql' ? (
                                    <p className='mt-6 text-xs text-zinc-400 leading-relaxed'>
                                        Postgres host access is managed by the server administrator via{' '}
                                        <code>pg_hba.conf</code> and isn&apos;t restricted per user from this panel.
                                    </p>
                                ) : (
                                    <div className={`mt-6`}>
                                        <Field
                                            type={'string'}
                                            id={'connections_from'}
                                            name={'connectionsFrom'}
                                            label={'Connections From'}
                                            description={
                                                'Where connections should be allowed from. Leave blank to allow connections from anywhere.'
                                            }
                                        />
                                    </div>
                                )}
                                <div className={`flex gap-3 justify-end my-6`}>
                                    <ActionButton variant='primary' type={'submit'}>
                                        Create Database
                                    </ActionButton>
                                </div>
                            </Form>
                        </div>
                    </Modal>
                )}
            </Formik>

            {!databases.length && loading ? (
                <div className='flex items-center justify-center py-12'>
                    <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-brand'></div>
                </div>
            ) : databases.length > 0 ? (
                <div
                    data-pyro-databases
                    className='sm:mx-14 mx-2 border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'
                >
                    {/* Table header — desktop only; mobile rows already self-label. */}
                    <div className='hidden md:flex items-center w-full px-4 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                        <div className='flex-1 min-w-0 pr-6'>Name</div>
                        <div className='w-44 pr-6'>Type</div>
                        <div className='w-72 pr-6 hidden lg:block'>Endpoint</div>
                        <div className='w-40 pr-6 hidden lg:block'>Username</div>
                        <div className='w-44 pr-6 hidden xl:block text-right'>Connections From</div>
                        <div className='w-44 pr-14 text-right'>Created At</div>
                        <div className='w-28 text-right' aria-hidden />
                    </div>
                    <For each={databases} memo>
                        {(database) => <DatabaseRow key={database.id} database={database} />}
                    </For>
                </div>
            ) : (
                <div className='flex flex-col items-center justify-center min-h-[60vh] py-12 px-4'>
                    <div className='text-center'>
                        <div className='w-16 h-16 mx-auto mb-4 rounded-full bg-[#ffffff11] flex items-center justify-center'>
                            <Database className='w-8 h-8 text-zinc-400' fill='currentColor' />
                        </div>
                        <h3 className='text-lg font-medium text-zinc-200 mb-2'>
                            {databaseLimit === 0 ? 'Databases unavailable' : 'No databases found'}
                        </h3>
                        <p className='text-sm text-zinc-400 max-w-sm'>
                            {databaseLimit === 0
                                ? 'Databases cannot be created for this server.'
                                : 'Your server does not have any databases. Create one to get started.'}
                        </p>
                    </div>
                </div>
            )}
        </ServerContentBlock>
    );
};

export default DatabasesContainer;

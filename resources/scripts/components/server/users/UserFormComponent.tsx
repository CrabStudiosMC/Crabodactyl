// Modified by Crabodactyl.
import { AntennaSignal, Calendar, Copy, Database, FolderOpen, Gear, Person, Server, Shield } from '@gravity-ui/icons';
import { Actions, useStoreActions, useStoreState } from 'easy-peasy';
import { Form, Formik } from 'formik';
import { useEffect, useMemo } from 'react';
import { array, object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import Field from '@/components/elements/Field';
import PermissionRow from '@/components/server/users/PermissionRow';

import createOrUpdateSubuser from '@/api/server/users/createOrUpdateSubuser';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';
import { Subuser } from '@/state/server/subusers';

import { useDeepCompareMemo } from '@/plugins/useDeepCompareMemo';
import { usePermissions } from '@/plugins/usePermissions';

interface Values {
    email: string;
    permissions: string[];
}

interface Props {
    subuser?: Subuser;
    onSuccess: (subuser: Subuser) => void;
    onCancel: () => void;
    flashKey: string;
    isSubmitting?: boolean;
    setIsSubmitting?: (submitting: boolean) => void;
}

const CardHeader = ({ title, action }: { title: string; action?: React.ReactNode }) => (
    <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
        <h3 className='text-base font-semibold tracking-tight text-zinc-100'>{title}</h3>
        {action}
    </div>
);

const PERMISSION_ICONS: Record<string, any> = {
    control: Server,
    user: Person,
    file: FolderOpen,
    backup: Copy,
    allocation: AntennaSignal,
    startup: Gear,
    database: Database,
    schedule: Calendar,
};

const UserFormComponent = ({ subuser, onSuccess, onCancel, flashKey, isSubmitting, setIsSubmitting }: Props) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const appendSubuser = ServerContext.useStoreActions((actions) => actions.subusers.appendSubuser);
    const { clearFlashes, clearAndAddHttpError } = useStoreActions(
        (actions: Actions<ApplicationStore>) => actions.flashes,
    );

    const isRootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const permissions = useStoreState((state) => state.permissions.data);
    const loggedInPermissions = ServerContext.useStoreState((state) => state.server.permissions);
    const [canEditUser] = usePermissions(subuser ? ['user.update'] : ['user.create']);

    const editablePermissions = useDeepCompareMemo(() => {
        const cleaned = Object.keys(permissions).map((key) =>
            Object.keys(permissions[key]?.keys ?? {}).map((pkey) => `${key}.${pkey}`),
        );

        const list: string[] = ([] as string[]).concat.apply([], Object.values(cleaned));

        if (isRootAdmin || (loggedInPermissions.length === 1 && loggedInPermissions[0] === '*')) {
            return list;
        }

        const allowed = new Set(loggedInPermissions);
        return list.filter((key) => allowed.has(key));
    }, [isRootAdmin, permissions, loggedInPermissions]);

    // Set-based lookup so each of the ~100 PermissionRow `disabled` props can
    // resolve in O(1) instead of doing Array.indexOf on every Formik render.
    const editablePermissionsSet = useMemo(() => new Set(editablePermissions), [editablePermissions]);

    const submit = (values: Values) => {
        if (setIsSubmitting) setIsSubmitting(true);
        clearFlashes(flashKey);

        createOrUpdateSubuser(uuid, values, subuser)
            .then((subuser) => {
                appendSubuser(subuser);
                onSuccess(subuser);
            })
            .catch((error) => {
                console.error(error);
                if (setIsSubmitting) setIsSubmitting(false);
                clearAndAddHttpError({ key: flashKey, error });
            });
    };

    useEffect(
        () => () => {
            clearFlashes(flashKey);
        },
        [],
    );

    return (
        <>
            <FlashMessageRender byKey={flashKey} />

            <Formik
                onSubmit={submit}
                initialValues={
                    {
                        email: subuser?.email || '',
                        permissions: subuser?.permissions || [],
                    } as Values
                }
                validationSchema={object().shape({
                    email: string()
                        .max(191, 'Email addresses must not exceed 191 characters.')
                        .email('A valid email address must be provided.')
                        .required('A valid email address must be provided.'),
                    permissions: array().of(string()),
                })}
            >
                {({ setFieldValue, values }) => {
                    const allSelected =
                        editablePermissions.length > 0 &&
                        editablePermissions.every((p) => values.permissions.includes(p));

                    return (
                        <Form className='flex flex-col gap-6'>
                            {!subuser && (
                                <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
                                    <CardHeader title='Invite user' />
                                    <div className='px-5 py-5'>
                                        <Field
                                            name='email'
                                            label='Email address'
                                            description="Enter the email address of the user you'd like to invite as a subuser of this server."
                                        />
                                    </div>
                                </div>
                            )}

                            <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
                                <CardHeader
                                    title='Permissions'
                                    action={
                                        canEditUser && (
                                            <button
                                                type='button'
                                                onClick={() => {
                                                    if (allSelected) {
                                                        setFieldValue('permissions', []);
                                                    } else {
                                                        setFieldValue('permissions', [...editablePermissions]);
                                                    }
                                                }}
                                                className='text-xs px-2.5 py-1 rounded-md border border-[#ffffff14] bg-[#ffffff05] text-zinc-300 hover:bg-[#ffffff0a] hover:border-[#ffffff20] hover:text-zinc-100 transition-colors cursor-pointer'
                                            >
                                                {allSelected ? 'Deselect all' : 'Select all'}
                                            </button>
                                        )
                                    }
                                />

                                <div className='px-5 py-5 flex flex-col gap-4'>
                                    {!isRootAdmin && loggedInPermissions[0] !== '*' && (
                                        <div className='flex items-start gap-2.5 px-3 py-2 rounded-md border border-brand/20 bg-brand/5 text-xs text-zinc-300'>
                                            <Shield
                                                width={14}
                                                height={14}
                                                fill='currentColor'
                                                className='text-brand shrink-0 mt-0.5'
                                            />
                                            <span>You can only assign permissions you already have on this server.</span>
                                        </div>
                                    )}

                                    {Object.keys(permissions)
                                        .filter((key) => key !== 'websocket')
                                        .map((key) => {
                                            const Icon = PERMISSION_ICONS[key] || Shield;
                                            const categoryPermissions = Object.keys(permissions[key]?.keys ?? {}).map(
                                                (pkey) => `${key}.${pkey}`,
                                            );
                                            const categoryAllSelected =
                                                categoryPermissions.length > 0 &&
                                                categoryPermissions.every((p) => values.permissions.includes(p));

                                            return (
                                                <div
                                                    key={key}
                                                    className='border border-[#ffffff10] rounded-lg bg-[#ffffff04]'
                                                >
                                                    <div className='flex items-start justify-between gap-3 px-4 py-3 border-b border-[#ffffff08]'>
                                                        <div className='flex items-start gap-2.5 min-w-0 flex-1'>
                                                            <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center text-zinc-300'>
                                                                <Icon width={14} height={14} fill='currentColor' />
                                                            </div>
                                                            <div className='min-w-0'>
                                                                <h4 className='text-sm font-semibold text-zinc-100 capitalize'>
                                                                    {key}
                                                                </h4>
                                                                {permissions[key]?.description && (
                                                                    <p className='text-xs text-zinc-400 mt-0.5 leading-relaxed'>
                                                                        {permissions[key]?.description}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {canEditUser && categoryPermissions.length > 0 && (
                                                            <button
                                                                type='button'
                                                                onClick={() => {
                                                                    if (categoryAllSelected) {
                                                                        setFieldValue(
                                                                            'permissions',
                                                                            values.permissions.filter(
                                                                                (p) => !categoryPermissions.includes(p),
                                                                            ),
                                                                        );
                                                                    } else {
                                                                        const next = [...values.permissions];
                                                                        categoryPermissions.forEach((p) => {
                                                                            if (
                                                                                !next.includes(p) &&
                                                                                editablePermissions.includes(p)
                                                                            ) {
                                                                                next.push(p);
                                                                            }
                                                                        });
                                                                        setFieldValue('permissions', next);
                                                                    }
                                                                }}
                                                                className='shrink-0 text-[11px] px-2 py-1 rounded-md border border-[#ffffff14] bg-[#ffffff05] text-zinc-300 hover:bg-[#ffffff0a] hover:border-[#ffffff20] hover:text-zinc-100 transition-colors cursor-pointer'
                                                            >
                                                                {categoryAllSelected ? 'Deselect' : 'Select all'}
                                                            </button>
                                                        )}
                                                    </div>

                                                    <div className='px-4 py-3 grid grid-cols-1 md:grid-cols-2 gap-3'>
                                                        {Object.keys(permissions[key]?.keys ?? {}).map((pkey) => {
                                                            const fullKey = `${key}.${pkey}`;
                                                            return (
                                                                <PermissionRow
                                                                    key={`permission_${fullKey}`}
                                                                    permission={fullKey}
                                                                    disabled={
                                                                        !canEditUser || !editablePermissionsSet.has(fullKey)
                                                                    }
                                                                />
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>

                            <Can action={subuser ? 'user.update' : 'user.create'}>
                                <div className='flex justify-end gap-2'>
                                    <ActionButton variant='secondary' type='button' onClick={onCancel}>
                                        Cancel
                                    </ActionButton>
                                    <ActionButton variant='primary' type='submit' disabled={isSubmitting}>
                                        {subuser ? 'Save changes' : 'Invite user'}
                                    </ActionButton>
                                </div>
                            </Can>
                        </Form>
                    );
                }}
            </Formik>
        </>
    );
};

export default UserFormComponent;

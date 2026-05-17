// Modified by Crabodactyl.
import { Copy, CopyCheck, Eye, EyeSlash, Key, Plus, TrashBin } from '@gravity-ui/icons';
import { format } from 'date-fns';
import { Actions, useStoreActions } from 'easy-peasy';
import { Field, Form, Formik, FormikHelpers } from 'formik';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Code from '@/components/elements/Code';
import FormikFieldWrapper from '@/components/elements/FormikFieldWrapper';
import Input from '@/components/elements/Input';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import PageContentBlock from '@/components/elements/PageContentBlock';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import { Dialog } from '@/components/elements/dialog';

import { createSSHKey, deleteSSHKey, useSSHKeys } from '@/api/account/ssh-keys';
import { httpErrorToHuman } from '@/api/http';

import { ApplicationStore } from '@/state';

import { useFlashKey } from '@/plugins/useFlash';

interface CreateValues {
    name: string;
    publicKey: string;
}

const FingerprintChip = ({ fingerprint, masked }: { fingerprint: string; masked: boolean }) => {
    const [copied, setCopied] = useState(false);
    const text = `SHA256:${fingerprint}`;
    const handleCopy = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (masked) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch {
            toast.error('Failed to copy to clipboard.');
        }
    };
    return (
        <button
            type='button'
            onClick={handleCopy}
            disabled={masked}
            title={masked ? 'Reveal to copy' : copied ? 'Copied' : 'Click to copy'}
            className={`inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 rounded-md border border-[#ffffff14] bg-[#ffffff05] text-zinc-200 transition-colors max-w-full ${
                masked ? 'cursor-default' : 'hover:bg-[#ffffff0a] hover:border-[#ffffff20] cursor-pointer'
            }`}
        >
            <span className='truncate'>{masked ? 'SHA256:••••••••••••••••' : text}</span>
            {!masked &&
                (copied ? (
                    <CopyCheck width={12} height={12} fill='currentColor' className='text-green-400 shrink-0' />
                ) : (
                    <Copy width={12} height={12} fill='currentColor' className='text-zinc-500 shrink-0' />
                ))}
        </button>
    );
};

const AccountSSHContainer = () => {
    const [deleteKey, setDeleteKey] = useState<{ name: string; fingerprint: string } | null>(null);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});

    const { clearAndAddHttpError } = useFlashKey('account:ssh-keys');
    const { addError, clearFlashes } = useStoreActions((actions: Actions<ApplicationStore>) => actions.flashes);
    const { data, isValidating, error, mutate } = useSSHKeys({
        revalidateOnMount: true,
        revalidateOnFocus: false,
    });

    useEffect(() => {
        clearAndAddHttpError(error);
    }, [error]);

    const doDeletion = () => {
        if (!deleteKey) return;
        clearAndAddHttpError();
        Promise.all([
            mutate((data) => data?.filter((value) => value.fingerprint !== deleteKey.fingerprint), false),
            deleteSSHKey(deleteKey.fingerprint),
        ])
            .catch((error) => {
                mutate(undefined, true).catch(console.error);
                clearAndAddHttpError(error);
            })
            .finally(() => setDeleteKey(null));
    };

    const submitCreate = (values: CreateValues, { setSubmitting, resetForm }: FormikHelpers<CreateValues>) => {
        clearFlashes('account:ssh-keys');
        createSSHKey(values.name, values.publicKey)
            .then((key) => {
                resetForm();
                setSubmitting(false);
                mutate((data) => (data || []).concat(key));
                setShowCreateModal(false);
            })
            .catch((error) => {
                console.error(error);
                addError({ key: 'account:ssh-keys', message: httpErrorToHuman(error) });
                setSubmitting(false);
            });
    };

    const toggleKeyVisibility = (fingerprint: string) => {
        setShowKeys((prev) => ({ ...prev, [fingerprint]: !prev[fingerprint] }));
    };

    return (
        <PageContentBlock title={'SSH Keys'}>
            <FlashMessageRender byKey='account:ssh-keys' />

            {showCreateModal && (
                <Dialog.Confirm
                    open={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    title='Add SSH Key'
                    confirm='Add Key'
                    onConfirmed={() => {
                        const form = document.getElementById('create-ssh-form') as HTMLFormElement;
                        if (form) (form.querySelector('button[type="submit"]') as HTMLButtonElement)?.click();
                    }}
                >
                    <Formik
                        onSubmit={submitCreate}
                        initialValues={{ name: '', publicKey: '' }}
                        validationSchema={object().shape({
                            name: string().required('SSH Key Name is required'),
                            publicKey: string().required('Public Key is required'),
                        })}
                    >
                        {({ isSubmitting }) => (
                            <Form id='create-ssh-form' className='space-y-4'>
                                <SpinnerOverlay visible={isSubmitting} />
                                <FormikFieldWrapper
                                    label='SSH Key Name'
                                    name='name'
                                    description='A name to identify this SSH key.'
                                >
                                    <Field name='name' as={Input} className='w-full' />
                                </FormikFieldWrapper>
                                <FormikFieldWrapper
                                    label='Public Key'
                                    name='publicKey'
                                    description='Enter your public SSH key.'
                                >
                                    <Field name='publicKey' as={Input} className='w-full' />
                                </FormikFieldWrapper>
                                <button type='submit' className='hidden' />
                            </Form>
                        )}
                    </Formik>
                </Dialog.Confirm>
            )}

            <MainPageHeader
                direction='column'
                title='SSH Keys'
                titleChildren={
                    <ActionButton
                        variant='primary'
                        onClick={() => setShowCreateModal(true)}
                        className='flex items-center gap-2'
                    >
                        <Plus width={16} height={16} fill='currentColor' />
                        Add SSH Key
                    </ActionButton>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Public SSH keys you&apos;ve added to your account. They authorize SFTP access without a password.
                </p>
            </MainPageHeader>

            <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm overflow-hidden'>
                <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                    <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Your keys</h3>
                    {data && data.length > 0 && (
                        <span className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border border-[#ffffff12] bg-[#ffffff05] text-zinc-400'>
                            {data.length} {data.length === 1 ? 'key' : 'keys'}
                        </span>
                    )}
                </div>

                <Dialog.Confirm
                    title={'Delete SSH Key'}
                    confirm={'Delete Key'}
                    open={!!deleteKey}
                    onClose={() => setDeleteKey(null)}
                    onConfirmed={doDeletion}
                >
                    Removing the <Code>{deleteKey?.name}</Code> SSH key will invalidate its usage across the panel.
                </Dialog.Confirm>

                {!data && isValidating ? (
                    <div className='py-12'>
                        <SpinnerOverlay visible />
                    </div>
                ) : !data || data.length === 0 ? (
                    <div className='px-5 py-14 text-center'>
                        <div className='w-12 h-12 mx-auto mb-3 rounded-full bg-[#ffffff08] flex items-center justify-center'>
                            <Key width={18} height={18} fill='currentColor' className='text-zinc-500' />
                        </div>
                        <h3 className='text-base font-semibold text-zinc-100'>No SSH keys yet</h3>
                        <p className='text-sm text-zinc-400 mt-1 max-w-md mx-auto'>
                            Add a public key to access your servers via SFTP without a password.
                        </p>
                    </div>
                ) : (
                    <div>
                        {data.map((key) => (
                            <div
                                key={key.fingerprint}
                                className='flex flex-col sm:flex-row sm:items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-3'
                            >
                                <div className='shrink-0 w-9 h-9 rounded-md bg-[#ffffff09] flex items-center justify-center text-zinc-300'>
                                    <Key width={16} height={16} fill='currentColor' />
                                </div>

                                <div className='flex-1 min-w-0 pr-3'>
                                    <p className='text-sm font-medium text-zinc-100 truncate'>{key.name}</p>
                                    <p className='text-xs text-zinc-500 mt-0.5'>
                                        Added {format(key.createdAt, "MMM d, yyyy 'at' h:mma")}
                                    </p>
                                </div>

                                <div className='flex items-center gap-1.5 shrink-0'>
                                    <FingerprintChip fingerprint={key.fingerprint} masked={!showKeys[key.fingerprint]} />
                                    <button
                                        type='button'
                                        onClick={() => toggleKeyVisibility(key.fingerprint)}
                                        aria-label={showKeys[key.fingerprint] ? 'Hide fingerprint' : 'Reveal fingerprint'}
                                        className='flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#ffffff14] transition-colors cursor-pointer'
                                    >
                                        {showKeys[key.fingerprint] ? (
                                            <EyeSlash width={14} height={14} fill='currentColor' />
                                        ) : (
                                            <Eye width={14} height={14} fill='currentColor' />
                                        )}
                                    </button>
                                    <ActionButton
                                        variant='danger'
                                        size='sm'
                                        onClick={() => setDeleteKey({ name: key.name, fingerprint: key.fingerprint })}
                                        className='flex items-center gap-1.5'
                                        aria-label='Delete SSH key'
                                    >
                                        <TrashBin width={14} height={14} fill='currentColor' />
                                        <span className='hidden sm:inline'>Delete</span>
                                    </ActionButton>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </PageContentBlock>
    );
};

export default AccountSSHContainer;

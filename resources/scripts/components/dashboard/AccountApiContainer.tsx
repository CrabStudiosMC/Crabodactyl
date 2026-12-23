// Modified by Crabodactyl.
import { Copy, CopyCheck, Eye, EyeSlash, Key, Plus, TrashBin } from '@gravity-ui/icons';
import { format } from 'date-fns';
import { Actions, useStoreActions } from 'easy-peasy';
import { Field, Form, Formik, FormikHelpers } from 'formik';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ApiKeyModal from '@/components/dashboard/ApiKeyModal';
import ActionButton from '@/components/elements/ActionButton';
import Code from '@/components/elements/Code';
import FormikFieldWrapper from '@/components/elements/FormikFieldWrapper';
import Input, { Textarea } from '@/components/elements/Input';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import PageContentBlock from '@/components/elements/PageContentBlock';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import { Dialog } from '@/components/elements/dialog';

import createApiKey from '@/api/account/createApiKey';
import deleteApiKey from '@/api/account/deleteApiKey';
import getApiKeys, { ApiKey } from '@/api/account/getApiKeys';
import { httpErrorToHuman } from '@/api/http';

import { ApplicationStore } from '@/state';

import { useFlashKey } from '@/plugins/useFlash';

interface CreateValues {
    description: string;
    allowedIps: string;
}

const CopyChip = ({ text, masked }: { text: string; masked: boolean }) => {
    const [copied, setCopied] = useState(false);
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
            <span className='truncate'>{masked ? '••••••••••••••••' : text}</span>
            {!masked &&
                (copied ? (
                    <CopyCheck width={12} height={12} fill='currentColor' className='text-green-400 shrink-0' />
                ) : (
                    <Copy width={12} height={12} fill='currentColor' className='text-zinc-500 shrink-0' />
                ))}
        </button>
    );
};

const AccountApiContainer = () => {
    const [deleteIdentifier, setDeleteIdentifier] = useState('');
    const [keys, setKeys] = useState<ApiKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [apiKey, setApiKey] = useState('');
    const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});

    const { clearAndAddHttpError } = useFlashKey('api-keys');
    const { addError, clearFlashes } = useStoreActions((actions: Actions<ApplicationStore>) => actions.flashes);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setLoadError(null);
        getApiKeys()
            .then((keys) => {
                if (!cancelled) setKeys(keys);
            })
            .catch((error) => {
                if (!cancelled) setLoadError(httpErrorToHuman(error));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [loadAttempt]);

    const doDeletion = (identifier: string) => {
        setLoading(true);
        clearAndAddHttpError();
        deleteApiKey(identifier)
            .then(() => setKeys((s) => [...(s || []).filter((key) => key.identifier !== identifier)]))
            .catch((error) => clearAndAddHttpError(error))
            .then(() => {
                setLoading(false);
                setDeleteIdentifier('');
            });
    };

    const submitCreate = (values: CreateValues, { setSubmitting, resetForm }: FormikHelpers<CreateValues>) => {
        clearFlashes('account:api-keys');
        createApiKey(values.description, values.allowedIps)
            .then(({ secretToken, ...key }) => {
                resetForm();
                setSubmitting(false);
                setApiKey(`${key.identifier}${secretToken}`);
                setKeys((s) => [...s!, key]);
                setShowCreateModal(false);
            })
            .catch((error) => {
                console.error(error);
                addError({ key: 'account:api-keys', message: httpErrorToHuman(error) });
                setSubmitting(false);
            });
    };

    const toggleKeyVisibility = (identifier: string) => {
        setShowKeys((prev) => ({ ...prev, [identifier]: !prev[identifier] }));
    };

    const revoking = deleteIdentifier.startsWith('mcp_');

    return (
        <PageContentBlock title={'API Keys'}>
            <FlashMessageRender byKey='account:api-keys' />
            <ApiKeyModal visible={apiKey.length > 0} onModalDismissed={() => setApiKey('')} apiKey={apiKey} />

            {/* Create API Key Modal */}
            {showCreateModal && (
                <Dialog.Confirm
                    open={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    title='Create API Key'
                    confirm='Create Key'
                    onConfirmed={() => {
                        const form = document.getElementById('create-api-form') as HTMLFormElement;
                        if (form) (form.querySelector('button[type="submit"]') as HTMLButtonElement)?.click();
                    }}
                >
                    <Formik
                        onSubmit={submitCreate}
                        initialValues={{ description: '', allowedIps: '' }}
                        validationSchema={object().shape({
                            allowedIps: string(),
                            description: string().required().min(4),
                        })}
                    >
                        {({ isSubmitting }) => (
                            <Form id='create-api-form' className='space-y-4'>
                                <SpinnerOverlay visible={isSubmitting} />
                                <FormikFieldWrapper
                                    id='api-key-description'
                                    label='Description'
                                    name='description'
                                    description='A description of this API key.'
                                >
                                    <Field id='api-key-description' name='description' as={Input} className='w-full' />
                                </FormikFieldWrapper>
                                <FormikFieldWrapper
                                    id='api-key-allowed-ips'
                                    label='Allowed IPs'
                                    name='allowedIps'
                                    description='Leave blank to allow any IP, otherwise list each IP on a new line. CIDR ranges are supported.'
                                >
                                    <Field
                                        id='api-key-allowed-ips'
                                        name='allowedIps'
                                        as={Textarea}
                                        rows={3}
                                        spellCheck={false}
                                        placeholder={'192.0.2.1\n198.51.100.0/24'}
                                        className='w-full'
                                    />
                                </FormikFieldWrapper>
                                <button type='submit' className='hidden' />
                            </Form>
                        )}
                    </Formik>
                </Dialog.Confirm>
            )}

            <MainPageHeader
                direction='column'
                title='API Keys'
                titleChildren={
                    <ActionButton
                        variant='primary'
                        onClick={() => setShowCreateModal(true)}
                        className='flex items-center gap-2'
                    >
                        <Plus width={16} height={16} fill='currentColor' />
                        New API Key
                    </ActionButton>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Manage personal access tokens for the panel API. Each key can be scoped to specific IP addresses.
                </p>
                <div className='flex flex-wrap items-center gap-2 text-sm text-neutral-400'>
                    MCP endpoint
                    <CopyChip text={window.location.origin + '/mcp'} masked={false} />
                    <span>Connect with OAuth or use a personal API key as a bearer token.</span>
                </div>
            </MainPageHeader>

            <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm overflow-hidden'>
                <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                    <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Your keys and connections</h3>
                    {keys.length > 0 && (
                        <span className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border border-[#ffffff12] bg-[#ffffff05] text-zinc-400'>
                            {keys.length} {keys.length === 1 ? 'key' : 'keys'}
                        </span>
                    )}
                </div>

                <Dialog.Confirm
                    title={revoking ? 'Revoke MCP access' : 'Delete API Key'}
                    confirm={revoking ? 'Revoke access' : 'Delete Key'}
                    open={!!deleteIdentifier}
                    onClose={() => setDeleteIdentifier('')}
                    onConfirmed={() => doDeletion(deleteIdentifier)}
                >
                    {revoking ? (
                        'This app will need your permission to reconnect.'
                    ) : (
                        <>
                            All requests using the <Code>{deleteIdentifier}</Code> key will be invalidated.
                        </>
                    )}
                </Dialog.Confirm>

                {loading && keys.length === 0 ? (
                    <div className='relative py-12'>
                        <SpinnerOverlay visible />
                    </div>
                ) : loadError ? (
                    <div className='px-5 py-10 text-center space-y-3'>
                        <p role='alert' className='text-sm text-red-400'>
                            {loadError}
                        </p>
                        <ActionButton variant='secondary' onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                            Retry
                        </ActionButton>
                    </div>
                ) : keys.length === 0 ? (
                    <div className='px-5 py-14 text-center'>
                        <div className='w-12 h-12 mx-auto mb-3 rounded-full bg-[#ffffff08] flex items-center justify-center'>
                            <Key width={18} height={18} fill='currentColor' className='text-zinc-500' />
                        </div>
                        <h3 className='text-base font-semibold text-zinc-100'>No API keys yet</h3>
                        <p className='text-sm text-zinc-400 mt-1 max-w-md mx-auto'>
                            Create a key to start using the panel API.
                        </p>
                    </div>
                ) : (
                    <div className='relative'>
                        <SpinnerOverlay visible={loading} />
                        {keys.map((key) => (
                            <div
                                key={key.identifier}
                                className='flex flex-col sm:flex-row sm:items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-3'
                            >
                                <div className='shrink-0 w-9 h-9 rounded-md bg-[#ffffff09] flex items-center justify-center text-zinc-300'>
                                    <Key width={16} height={16} fill='currentColor' />
                                </div>

                                <div className='flex-1 min-w-0 pr-3'>
                                    <p className='text-sm font-medium text-zinc-100 truncate'>{key.description}</p>
                                    <p className='text-xs text-zinc-500 mt-0.5'>
                                        Last used{' '}
                                        {key.lastUsedAt ? format(key.lastUsedAt, "MMM d, yyyy 'at' h:mma") : 'never'}
                                    </p>
                                </div>

                                <div className='flex items-center gap-1.5 shrink-0'>
                                    {key.identifier.startsWith('mcp_') ? (
                                        <ActionButton
                                            variant='danger'
                                            size='sm'
                                            onClick={() => setDeleteIdentifier(key.identifier)}
                                        >
                                            Revoke access
                                        </ActionButton>
                                    ) : (
                                        <>
                                            <CopyChip text={key.identifier} masked={!showKeys[key.identifier]} />
                                            <button
                                                type='button'
                                                onClick={() => toggleKeyVisibility(key.identifier)}
                                                aria-label={showKeys[key.identifier] ? 'Hide key' : 'Reveal key'}
                                                className='flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#ffffff14] transition-colors cursor-pointer'
                                            >
                                                {showKeys[key.identifier] ? (
                                                    <EyeSlash width={14} height={14} fill='currentColor' />
                                                ) : (
                                                    <Eye width={14} height={14} fill='currentColor' />
                                                )}
                                            </button>
                                            <ActionButton
                                                variant='danger'
                                                size='sm'
                                                onClick={() => setDeleteIdentifier(key.identifier)}
                                                className='flex items-center gap-1.5'
                                                aria-label='Delete API key'
                                            >
                                                <TrashBin width={14} height={14} fill='currentColor' />
                                                <span className='hidden sm:inline'>Delete</span>
                                            </ActionButton>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </PageContentBlock>
    );
};

export default AccountApiContainer;

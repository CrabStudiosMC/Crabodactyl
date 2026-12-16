import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';

import ActionButton from '@/components/elements/ActionButton';
import Input from '@/components/elements/Input';

import {
    type Passkey,
    listPasskeys,
    passkeyError,
    passkeyUnavailable,
    registerPasskey,
    removePasskey,
    renamePasskey,
} from '@/api/passkeys';

type Action = { type: 'add' } | { type: 'rename' | 'remove'; key: Passkey };

export default function PasskeysForm() {
    const [action, setAction] = useState<Action | null>(null);
    const [progress, setProgress] = useState('');
    const [formError, setFormError] = useState('');
    const busy = !!progress;
    const { data, error, mutate } = useSWR('account:passkeys', listPasskeys, { revalidateOnFocus: !busy });

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!action || busy) return;

        const fields = new FormData(event.currentTarget);
        const name = String(fields.get('name') ?? '').trim();
        const password = String(fields.get('password') ?? '');
        setFormError('');
        setProgress('Saving changes…');
        try {
            if (action.type === 'add') {
                const key = await registerPasskey(name, password, setProgress);
                await mutate((keys = []) => [key, ...keys.filter((item) => item.id !== key.id)], { revalidate: false });
                toast.success('Passkey added.');
            } else if (action.type === 'rename') {
                await renamePasskey(action.key.id, name);
                toast.success('Passkey renamed.');
            } else {
                await removePasskey(action.key.id, password);
                toast.success('Passkey removed.');
            }
            setAction(null);
            if (action.type !== 'add') await mutate();
        } catch (error) {
            setFormError(passkeyError(error));
        } finally {
            setProgress('');
        }
    };

    return (
        <div className='space-y-4 text-sm'>
            <p>
                Sign in with your fingerprint, face or device PIN. Two-factor authentication still applies if enabled.
            </p>
            {passkeyUnavailable && <p className='text-zinc-400'>{passkeyUnavailable}</p>}
            {error ? (
                <p role='alert' className='text-red-300'>
                    {passkeyError(error)}
                </p>
            ) : !data ? (
                <p>Loading passkeys…</p>
            ) : data.length === 0 ? (
                !action && <p className='text-zinc-400'>No passkeys registered.</p>
            ) : (
                <ul className='divide-y divide-white/10'>
                    {data.map((key) => (
                        <li key={key.id} className='flex flex-wrap items-center justify-between gap-3 py-3'>
                            <div className='min-w-0'>
                                <p className='break-words font-medium'>{key.name}</p>
                                <p className='text-xs text-zinc-400'>
                                    {key.last_used_at
                                        ? `Last used ${new Date(key.last_used_at).toLocaleString()}`
                                        : 'Never used'}
                                </p>
                            </div>
                            <div className='flex gap-2'>
                                <ActionButton
                                    size='sm'
                                    variant='secondary'
                                    disabled={!!action}
                                    onClick={() => setAction({ type: 'rename', key })}
                                >
                                    Rename
                                </ActionButton>
                                <ActionButton
                                    size='sm'
                                    variant='danger'
                                    disabled={!!action}
                                    onClick={() => setAction({ type: 'remove', key })}
                                >
                                    Remove
                                </ActionButton>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            {action ? (
                <form onSubmit={submit} className='flex flex-col gap-6'>
                    {action.type === 'remove' ? (
                        <p className='break-words'>
                            Remove “{action.key.name}” from this account? You can still sign in with your password.
                        </p>
                    ) : (
                        <label className='flex flex-col gap-2'>
                            <span className='text-[#ffffff77]'>Passkey name</span>
                            <Input
                                name='name'
                                autoComplete='off'
                                data-1p-ignore
                                defaultValue={action.type === 'rename' ? action.key.name : ''}
                                required
                                pattern='.*\S.*'
                                maxLength={255}
                                disabled={busy}
                            />
                        </label>
                    )}
                    {action.type !== 'rename' && (
                        <label className='flex flex-col gap-2'>
                            <span className='text-[#ffffff77]'>Current password</span>
                            <Input
                                name='password'
                                type='password'
                                autoComplete='current-password'
                                required
                                disabled={busy}
                            />
                        </label>
                    )}
                    {formError && (
                        <p role='alert' className='text-red-300'>
                            {formError}
                        </p>
                    )}
                    {progress && <p role='status'>{progress}</p>}
                    <div className='flex flex-wrap gap-2'>
                        <ActionButton
                            type='submit'
                            disabled={busy}
                            variant={action.type === 'remove' ? 'danger' : 'primary'}
                        >
                            {busy
                                ? 'Please wait…'
                                : action.type === 'add'
                                  ? 'Create passkey'
                                  : action.type === 'rename'
                                    ? 'Save name'
                                    : 'Remove passkey'}
                        </ActionButton>
                        <ActionButton
                            type='button'
                            variant='secondary'
                            disabled={busy}
                            onClick={() => {
                                setFormError('');
                                setAction(null);
                            }}
                        >
                            Cancel
                        </ActionButton>
                    </div>
                </form>
            ) : (
                !passkeyUnavailable && (
                    <ActionButton disabled={!data || busy} onClick={() => setAction({ type: 'add' })}>
                        Add passkey
                    </ActionButton>
                )
            )}
        </div>
    );
}

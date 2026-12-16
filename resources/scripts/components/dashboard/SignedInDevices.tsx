import { ChevronLeft, Display, Smartphone } from '@gravity-ui/icons';
import { format } from 'date-fns';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import PageContentBlock from '@/components/elements/PageContentBlock';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';

import { SignedInDevice, signOutDevices, useDevices } from '@/api/account/devices';
import { httpErrorToHuman } from '@/api/http';

const deviceName = (agent: string) => {
    const browser = [
        [/Edg(?:e|A|iOS)?\//, 'Edge'],
        [/OPR\//, 'Opera'],
        [/SamsungBrowser\//, 'Samsung Internet'],
        [/Firefox\/|FxiOS\//, 'Firefox'],
        [/Chrome\/|CriOS\//, 'Chrome'],
        [/Safari\//, 'Safari'],
    ] as const;
    const platform = [
        [/iPhone/, 'iPhone'],
        [/iPad|Macintosh.*Mobile/, 'iPad'],
        [/Android/, 'Android'],
        [/Windows/, 'Windows'],
        [/CrOS/, 'ChromeOS'],
        [/Macintosh/, 'macOS'],
        [/Linux/, 'Linux'],
    ] as const;

    const name = browser.find(([pattern]) => pattern.test(agent))?.[1] ?? 'Unknown browser';
    const os = platform.find(([pattern]) => pattern.test(agent))?.[1];
    return os ? `${name} on ${os}` : name;
};

const SignedInDevices = () => {
    const { data, error, mutate } = useDevices();
    const [target, setTarget] = useState<SignedInDevice | 'all' | null>(null);
    const [pending, setPending] = useState(false);

    const signOut = async () => {
        if (!target || pending) return;
        setPending(true);
        try {
            await signOutDevices(target === 'all' ? target : target.id);
            toast.success(target === 'all' ? 'All other devices signed out.' : 'Device signed out.');
        } catch (error) {
            toast.error(httpErrorToHuman(error));
        } finally {
            setPending(false);
            setTarget(null);
            void mutate();
        }
    };

    return (
        <PageContentBlock title='Signed-in devices'>
            <Link to='/account' className='mb-5 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white'>
                <ChevronLeft /> Settings
            </Link>
            <MainPageHeader
                title='Signed-in devices'
                subtitle='Each browser sign-in appears separately, even on the same device.'
            />
            {error ? (
                <div role='alert' className='flex items-center gap-3 text-sm text-red-300'>
                    Could not load your devices.
                    <ActionButton variant='secondary' size='sm' onClick={() => void mutate()}>
                        Try again
                    </ActionButton>
                </div>
            ) : !data ? (
                <Spinner centered />
            ) : (
                <>
                    <ul className='divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.025]'>
                        {data.map((device) => {
                            const Icon = /Mobile|Android|iPad/.test(device.user_agent) ? Smartphone : Display;
                            return (
                                <li
                                    key={device.id}
                                    className='grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 p-5 sm:grid-cols-[auto_1fr_auto]'
                                >
                                    <Icon width={24} height={24} className='shrink-0 text-zinc-400' />
                                    <div className='min-w-0'>
                                        <div className='flex flex-wrap items-center gap-2 font-semibold text-zinc-100'>
                                            {deviceName(device.user_agent)}
                                            {device.current && (
                                                <span className='rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300'>
                                                    This device
                                                </span>
                                            )}
                                        </div>
                                        <p className='mt-1 text-sm text-zinc-400'>
                                            Last active{' '}
                                            <time dateTime={device.last_activity}>
                                                {format(new Date(device.last_activity), 'd MMM yyyy, HH:mm')}
                                            </time>
                                            {device.ip_address && (
                                                <span className='break-all'> · {device.ip_address}</span>
                                            )}
                                        </p>
                                    </div>
                                    {!device.current && (
                                        <ActionButton
                                            className='col-start-2 justify-self-start sm:col-start-3'
                                            variant='secondary'
                                            size='sm'
                                            onClick={() => setTarget(device)}
                                        >
                                            Sign out
                                        </ActionButton>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    <div className='mt-6 flex justify-end'>
                        {data.length > 1 ? (
                            <ActionButton variant='danger' onClick={() => setTarget('all')}>
                                Sign out all other devices
                            </ActionButton>
                        ) : (
                            <p className='text-sm text-zinc-400'>No other devices are signed in.</p>
                        )}
                    </div>
                </>
            )}
            <Dialog.Confirm
                open={!!target}
                title={target === 'all' ? 'Sign out all other devices?' : 'Sign out another device?'}
                confirm='Sign out'
                loading={pending}
                onClose={() => !pending && setTarget(null)}
                onConfirmed={signOut}
            >
                {target === 'all'
                    ? 'You’ll stay signed in here. All other browsers will need to sign in again.'
                    : `${target && deviceName(target.user_agent)} will need to sign in again. You’ll stay signed in here.`}
            </Dialog.Confirm>
        </PageContentBlock>
    );
};

export default SignedInDevices;

// Modified by Crabodactyl.
import { Copy, CopyCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { Suspense, lazy, useState } from 'react';
import isEqual from 'react-fast-compare';
import { toast } from 'sonner';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import SaveIndicator, { SaveState } from '@/components/elements/SaveIndicator';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import ReinstallServerBox from '@/components/server/settings/ReinstallServerBox';
import { SoftwareSkeleton, StartupSkeleton } from '@/components/server/settings/SettingsSkeletons';

import { ip } from '@/lib/formatters';

import { ServerContext } from '@/state/server';

import RenameServerBox from './RenameServerBox';

// Kept lazy (as they were when they had their own routes) so the egg-switcher
// wizard and startup editor stay out of the eager settings chunk.
const ShellContainer = lazy(() => import('@/components/server/shell/ShellContainer'));
const StartupContainer = lazy(() => import('@/components/server/startup/StartupContainer'));

const CopyValue = ({ value, mono = true }: { value: string; mono?: boolean }) => {
    const [copied, setCopied] = useState(false);
    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(value);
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
            title={copied ? 'Copied' : 'Click to copy'}
            className={`group inline-flex items-center gap-2 max-w-full px-2.5 py-1 rounded-md border border-[#ffffff14] bg-[#ffffff05] text-zinc-200 hover:bg-[#ffffff0a] hover:border-[#ffffff20] transition-colors cursor-pointer ${
                mono ? 'font-mono text-xs' : 'text-sm'
            }`}
        >
            <span className='truncate'>{value}</span>
            {copied ? (
                <CopyCheck width={12} height={12} fill='currentColor' className='text-green-400 shrink-0' />
            ) : (
                <Copy
                    width={12}
                    height={12}
                    fill='currentColor'
                    className='text-zinc-500 group-hover:text-zinc-300 shrink-0'
                />
            )}
        </button>
    );
};

const SettingsRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className='flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4'>
        <span className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500 shrink-0'>{label}</span>
        <div className='min-w-0 sm:max-w-[70%] flex justify-start sm:justify-end'>{children}</div>
    </div>
);

/**
 * The panel-standard settings card: gradient panel, header bar with an h3 title
 * (and optional action), and a padded body. Matches the SFTP Access / Debug
 * Info cards so every section on the page reads as one system.
 */
const SettingsCard = ({
    title,
    action,
    bodyClassName = 'px-5 py-4',
    children,
}: {
    title: string;
    action?: React.ReactNode;
    bodyClassName?: string;
    children: React.ReactNode;
}) => (
    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
        <div className='flex items-center justify-between gap-3 px-5 py-3 min-h-[52px] border-b border-[#ffffff08]'>
            <h3 className='text-base font-semibold tracking-tight text-zinc-100'>{title}</h3>
            {action}
        </div>
        <div className={bodyClassName}>{children}</div>
    </div>
);

const SettingsContainer = () => {
    const [startupSaveState, setStartupSaveState] = useState<SaveState>('idle');
    const [softwareSaveState, setSoftwareSaveState] = useState<SaveState>('idle');
    const username = useStoreState((state) => state.user.data!.username);
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const node = ServerContext.useStoreState((state) => state.server.data!.node);
    const sftp = ServerContext.useStoreState((state) => state.server.data!.sftpDetails, isEqual);

    const sftpAddress = `sftp://${ip(sftp.ip)}:${sftp.port}`;
    const sftpUser = `${username}.${id}`;

    return (
        <ServerContentBlock title={'Settings'}>
            <FlashMessageRender byKey={'settings'} />
            <MainPageHeader direction='column' title={'Settings'}>
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Manage server name, SFTP access, reinstallation, startup configuration, and software.
                </p>
            </MainPageHeader>

            <div className='flex flex-col gap-6'>
                <Can matchAny action={['startup.read', 'startup.update', 'startup.docker-image']}>
                    <SettingsCard title='Startup' action={<SaveIndicator state={startupSaveState} />}>
                        <Suspense fallback={<StartupSkeleton />}>
                            <StartupContainer embedded onSaveStateChange={setStartupSaveState} />
                        </Suspense>
                    </SettingsCard>
                </Can>

                <Can action={'startup.software'}>
                    <SettingsCard title='Software' action={<SaveIndicator state={softwareSaveState} />}>
                        <Suspense fallback={<SoftwareSkeleton />}>
                            <ShellContainer embedded onSaveStateChange={setSoftwareSaveState} />
                        </Suspense>
                    </SettingsCard>
                </Can>

                <Can action={'settings.rename'}>
                    <RenameServerBox />
                </Can>

                <Can action={'file.sftp'}>
                    <SettingsCard
                        title='SFTP Access'
                        action={
                            <a href={`sftp://${sftpUser}@${ip(sftp.ip)}:${sftp.port}`}>
                                <ActionButton variant='secondary' size='sm'>
                                    Launch SFTP
                                </ActionButton>
                            </a>
                        }
                    >
                        <div className='flex flex-col gap-3'>
                            <SettingsRow label='Server Address'>
                                <CopyValue value={sftpAddress} />
                            </SettingsRow>
                            <SettingsRow label='Username'>
                                <CopyValue value={sftpUser} />
                            </SettingsRow>
                            <div className='mt-1 flex items-start gap-2 text-xs text-zinc-400 leading-relaxed border-l-2 border-brand/60 pl-3'>
                                Your SFTP password is the same as the password you use to sign in to the panel.
                            </div>
                        </div>
                    </SettingsCard>
                </Can>

                <SettingsCard title='Debug Info'>
                    <div className='flex flex-col gap-3'>
                        <SettingsRow label='Node'>
                            <CopyValue value={node} />
                        </SettingsRow>
                        <SettingsRow label='Server ID'>
                            <CopyValue value={uuid} />
                        </SettingsRow>
                    </div>
                </SettingsCard>

                <Can action={'settings.reinstall'}>
                    <ReinstallServerBox />
                </Can>
            </div>
        </ServerContentBlock>
    );
};

export default SettingsContainer;

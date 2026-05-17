// Modified by Crabodactyl.
import { ArrowRightArrowLeft, Box, CloudArrowUpIn } from '@gravity-ui/icons';

import ScreenBlock from '@/components/elements/ScreenBlock';

import { ServerContext } from '@/state/server';

const ActiveStateCard = ({
    icon: Icon,
    title,
    description,
}: {
    icon: React.ComponentType<{ width?: number; height?: number; fill?: string; className?: string }>;
    title: string;
    description: string;
}) => (
    <div className='w-full h-full flex items-center justify-center px-6'>
        <div className='w-full max-w-md bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-2xl shadow-sm p-8 text-center'>
            <div className='w-16 h-16 mx-auto mb-5 rounded-full bg-brand/20 flex items-center justify-center text-brand'>
                <Icon width={26} height={26} fill='currentColor' />
            </div>

            <h1 className='text-xl font-semibold text-zinc-100 tracking-tight'>{title}</h1>
            <p className='text-sm text-zinc-400 mt-2 leading-relaxed'>{description}</p>

            {/* Indeterminate progress bar */}
            <div className='mt-6 relative h-1 rounded-full bg-[#ffffff10] overflow-hidden'>
                <span
                    aria-hidden
                    className='absolute inset-y-0 left-0 w-1/3 rounded-full bg-brand'
                    style={{ animation: 'pyro-progress-shimmer 1.6s ease-in-out infinite' }}
                />
            </div>
        </div>
    </div>
);

const ConflictStateRenderer = () => {
    const status = ServerContext.useStoreState((state) => state.server.data?.status || null);
    const isTransferring = ServerContext.useStoreState((state) => state.server.data?.isTransferring || false);
    const isNodeUnderMaintenance = ServerContext.useStoreState(
        (state) => state.server.data?.isNodeUnderMaintenance || false,
    );

    if (status === 'installing' || status === 'install_failed' || status === 'reinstall_failed') {
        return (
            <ActiveStateCard
                icon={Box}
                title='Installing'
                description="Your server's install script is running. This usually only takes a moment — stats and the console will come back online as soon as it finishes."
            />
        );
    }

    if (isTransferring) {
        return (
            <ActiveStateCard
                icon={ArrowRightArrowLeft}
                title='Transferring'
                description='Your server is moving to a new node. The panel will reconnect automatically once the transfer finishes.'
            />
        );
    }

    if (status === 'restoring_backup') {
        return (
            <ActiveStateCard
                icon={CloudArrowUpIn}
                title='Restoring from backup'
                description='Files are being copied back into place from your selected backup. The console and stats will return automatically once the restore completes.'
            />
        );
    }

    if (status === 'suspended') {
        return <ScreenBlock title={'Server Suspended'} message={'This server is suspended and cannot be accessed.'} />;
    }

    if (isNodeUnderMaintenance) {
        return (
            <ScreenBlock
                title={'Node under Maintenance'}
                message={'The node of this server is currently under maintenance.'}
            />
        );
    }

    // Fallback — generic restoring/transferring catch-all.
    return (
        <ScreenBlock
            title={'Server Unavailable'}
            message={'Your server is temporarily unavailable. Please check back in a few minutes.'}
        />
    );
};

export default ConflictStateRenderer;

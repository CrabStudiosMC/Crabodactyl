// Modified by Crabodactyl.
import { BranchesDown } from '@gravity-ui/icons';
import { For } from 'million/react';
import { useEffect, useState } from 'react';
import isEqual from 'react-fast-compare';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import AllocationRow from '@/components/server/network/AllocationRow';
import NetworkStatsTiles from '@/components/server/network/NetworkStatsTiles';

import createServerAllocation from '@/api/server/network/createServerAllocation';
import getServerAllocations from '@/api/swr/getServerAllocations';

import { ServerContext } from '@/state/server';

import { useDeepCompareEffect } from '@/plugins/useDeepCompareEffect';
import { useFlashKey } from '@/plugins/useFlash';

const NetworkContainer = () => {
    const [_, setLoading] = useState(false);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const allocationLimit = ServerContext.useStoreState((state) => state.server.data!.featureLimits.allocations);
    const allocations = ServerContext.useStoreState((state) => state.server.data!.allocations, isEqual);
    const setServerFromState = ServerContext.useStoreActions((actions) => actions.server.setServerFromState);

    const { clearFlashes, clearAndAddHttpError } = useFlashKey('server:network');
    const { data, error, mutate } = getServerAllocations();

    useEffect(() => {
        mutate(allocations);
    }, []);

    useEffect(() => {
        clearAndAddHttpError(error);
    }, [error]);

    useDeepCompareEffect(() => {
        if (!data) return;

        setServerFromState((state) => ({ ...state, allocations: data }));
    }, [data]);

    const onCreateAllocation = () => {
        clearFlashes();

        setLoading(true);
        createServerAllocation(uuid)
            .then((allocation) => {
                setServerFromState((s) => ({ ...s, allocations: s.allocations.concat(allocation) }));
                return mutate(data?.concat(allocation), false);
            })
            .catch((error) => clearAndAddHttpError(error))
            .then(() => setLoading(false));
    };

    return (
        <ServerContentBlock title={'Networking'}>
            <FlashMessageRender byKey={'server:network'} />

            <MainPageHeader
                direction='column'
                title={'Networking'}
                titleChildren={
                    data && (
                        <Can action={'allocation.create'}>
                            <div className='flex items-center gap-3'>
                                {allocationLimit === null && (
                                    <span className='text-sm text-zinc-400'>{data.length} ports (unlimited)</span>
                                )}
                                {allocationLimit > 0 && (
                                    <span className='text-sm text-zinc-400'>
                                        {data.length} of {allocationLimit} ports
                                    </span>
                                )}
                                {allocationLimit === 0 && (
                                    <span className='text-sm text-red-400'>Ports disabled</span>
                                )}
                                {(allocationLimit === null ||
                                    (allocationLimit > 0 && allocationLimit > data.length)) && (
                                    <ActionButton variant='primary' onClick={onCreateAllocation}>
                                        New Allocation
                                    </ActionButton>
                                )}
                            </div>
                        </Can>
                    )
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Configure network settings for your server. Manage IP addresses and ports that your server can bind
                    to for incoming connections.
                </p>
            </MainPageHeader>

            <NetworkStatsTiles />

            {!data ? (
                <div className='flex items-center justify-center py-12'>
                    <div className='flex flex-col items-center gap-3'>
                        <div className='animate-spin rounded-full h-6 w-6 border-b-2 border-brand'></div>
                        <p className='text-sm text-neutral-400'>Loading allocations...</p>
                    </div>
                </div>
            ) : data.length > 0 ? (
                <div
                    data-pyro-network-container-allocations
                    className='border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'
                >
                    {/* Table header — desktop only */}
                    <div className='hidden md:flex items-center px-4 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                        <div className='w-128 pr-6'>Address</div>
                        <div className='flex-1 pr-6 pl-2'>Notes</div>
                        <div className='w-48 text-right' aria-hidden />
                    </div>
                    <For each={data} memo>
                        {(allocation) => (
                            <AllocationRow key={`${allocation.ip}:${allocation.port}`} allocation={allocation} />
                        )}
                    </For>
                </div>
            ) : (
                <div className='flex flex-col items-center justify-center min-h-[60vh] py-12 px-4'>
                    <div className='text-center'>
                        <div className='w-12 h-12 mx-auto mb-4 rounded-full bg-[#ffffff11] flex items-center justify-center'>
                            <BranchesDown width={22} height={22} fill='currentColor' className='text-zinc-400' />
                        </div>
                        <h4 className='text-lg font-medium text-zinc-200 mb-2'>
                            {allocationLimit === 0 ? 'Allocations unavailable' : 'No allocations found'}
                        </h4>
                        <p className='text-sm text-zinc-400 max-w-sm text-center'>
                            {allocationLimit === 0
                                ? 'Network allocations cannot be created for this server.'
                                : 'No port allocations are assigned to this server.'}
                        </p>
                    </div>
                </div>
            )}
        </ServerContentBlock>
    );
};

export default NetworkContainer;

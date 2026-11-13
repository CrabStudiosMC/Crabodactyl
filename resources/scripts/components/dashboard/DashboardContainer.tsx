// Modified by Crabodactyl.
import { ArrowLeft, ArrowUpArrowDown, House } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';

import ServerOrderEditor from '@/components/dashboard/ServerOrderEditor';
import ServerRow from '@/components/dashboard/ServerRow';
import PageContentBlock from '@/components/elements/PageContentBlock';
import Pagination from '@/components/elements/Pagination';
import Spinner from '@/components/elements/Spinner';

import getServers from '@/api/getServers';
import { PaginatedResult } from '@/api/http';
import { Server } from '@/api/server/getServer';

import useFlash from '@/plugins/useFlash';

const SKELETON_TIMING =
    'linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1)';

const DashboardContainer = () => {
    const { search } = useLocation();
    const defaultPage = Number(new URLSearchParams(search).get('page') || '1');

    const [page, setPage] = useState(!isNaN(defaultPage) && defaultPage > 0 ? defaultPage : 1);
    const [reordering, setReordering] = useState(false);
    const [orderBusy, setOrderBusy] = useState(false);
    const reorderButtonRef = useRef<HTMLButtonElement>(null);
    const restoreReorderFocus = useRef(false);
    const { mutate } = useSWRConfig();
    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);

    const { data: servers, error } = useSWR<PaginatedResult<Server>>(
        ['/api/client/servers', 'summary', rootAdmin, page],
        () => getServers({ page, view: 'summary', type: rootAdmin ? 'admin-all' : undefined }),
        { revalidateOnFocus: false },
    );

    useEffect(() => {
        if (reordering) restoreReorderFocus.current = true;
        else if (restoreReorderFocus.current && reorderButtonRef.current) {
            reorderButtonRef.current.focus();
            restoreReorderFocus.current = false;
        }
    }, [reordering, servers]);

    useEffect(() => {
        if (!servers) return;
        if (servers.pagination.currentPage > 1 && !servers.items.length) {
            setPage(1);
        }
    }, [servers?.pagination.currentPage]);

    useEffect(() => {
        // Don't use react-router to handle changing this part of the URL, otherwise it
        // triggers a needless re-render. We just want to track this in the URL incase the
        // user refreshes the page.
        window.history.replaceState(null, document.title, `/${page <= 1 ? '' : `?page=${page}`}`);
    }, [page]);

    useEffect(() => {
        if (error) clearAndAddHttpError({ key: 'dashboard', error });
        if (!error) clearFlashes('dashboard');
    }, [error]);

    return (
        <PageContentBlock title={'Dashboard'} showFlashKey={'dashboard'}>
            <div className='w-full h-full min-h-full flex-1 flex flex-col px-2 sm:px-0'>
                <div
                    className='skeleton-anim-2 mb-3 sm:mb-4'
                    style={{ animationDelay: '20ms', animationTimingFunction: SKELETON_TIMING }}
                >
                    <div className='mt-8 mb-8 flex items-center justify-between gap-4 md:mt-0'>
                        <h1 className='text-2xl sm:text-3xl md:text-4xl lg:text-[52px] font-extrabold leading-[98%] tracking-[-0.02em] sm:tracking-[-0.06em] md:tracking-[-0.14rem]'>
                            Servers
                        </h1>
                        {(reordering || (servers?.pagination.total ?? 0) > 1) && (
                            <button
                                ref={reorderButtonRef}
                                type='button'
                                aria-label={reordering ? 'Back to servers' : 'Reorder servers'}
                                title={reordering ? 'Back to servers' : 'Reorder servers'}
                                disabled={orderBusy}
                                className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#ffffff12] bg-[#ffffff05] text-zinc-400 transition-colors hover:bg-[#ffffff0d] hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-wait'
                                onClick={() => {
                                    if (reordering) {
                                        void mutate(
                                            (key) => Array.isArray(key) && key[0] === '/api/client/servers',
                                            undefined,
                                            { revalidate: true },
                                        );
                                        setPage(1);
                                    }
                                    setReordering(!reordering);
                                }}
                            >
                                {orderBusy ? (
                                    <Spinner size='small' />
                                ) : reordering ? (
                                    <ArrowLeft width={18} height={18} aria-hidden />
                                ) : (
                                    <ArrowUpArrowDown width={18} height={18} aria-hidden />
                                )}
                            </button>
                        )}
                    </div>
                </div>
                {reordering ? (
                    <ServerOrderEditor rootAdmin={rootAdmin} onBusyChange={setOrderBusy} />
                ) : !servers ? (
                    <div className='flex items-center justify-center py-12'>
                        <Spinner />
                    </div>
                ) : (
                    <Pagination data={servers} onPageSelect={setPage}>
                        {({ items }) =>
                            items.length > 0 ? (
                                <div className='flex h-full w-full flex-col gap-3 overflow-hidden rounded-lg'>
                                    {items.map((server, index) => (
                                        <div
                                            key={server.uuid}
                                            className='skeleton-anim-2'
                                            style={{
                                                animationDelay: `${Math.min(index, 5) * 30 + 40}ms`,
                                                animationTimingFunction: SKELETON_TIMING,
                                            }}
                                        >
                                            <ServerRow className='flex-row' server={server} />
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className='flex flex-col items-center justify-center py-12 px-4'>
                                    <div className='text-center'>
                                        <div className='w-16 h-16 mx-auto mb-4 rounded-full bg-[#ffffff11] flex items-center justify-center'>
                                            <House width={28} height={28} color='white' />
                                        </div>
                                        <h3 className='text-lg font-medium text-zinc-200 mb-2'>No servers found</h3>
                                        <p className='text-sm text-zinc-400 max-w-sm'>
                                            There are no servers available to your account.
                                        </p>
                                    </div>
                                </div>
                            )
                        }
                    </Pagination>
                )}
            </div>
        </PageContentBlock>
    );
};

export default DashboardContainer;

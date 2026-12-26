// Modified by Crabodactyl.
import { Box } from '@gravity-ui/icons';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import Pagination from '@/components/elements/Pagination';
import Spinner from '@/components/elements/Spinner';

import { ModCard } from './ModCard';
import { type Mod, ModrinthService, useGlobalStateContext } from './config';

const PAGE_SIZE = 20;

export const ModList = () => {
    const { selectedLoaders, selectedVersions, searchQuery } = useGlobalStateContext();
    const list = useRef<HTMLDivElement>(null);
    const filters = JSON.stringify([searchQuery, selectedLoaders, selectedVersions]);
    const [previousFilters, setPreviousFilters] = useState(filters);
    const [page, setPage] = useState(1);
    const [results, setResults] = useState<{ mods: Mod[]; total: number; page: number }>({
        mods: [],
        total: 0,
        page: 1,
    });
    const { mods, total } = results;
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [retry, setRetry] = useState(0);

    // Keep matching cards mounted so pending install confirmations survive a filter change.
    if (filters !== previousFilters) {
        setPreviousFilters(filters);
        setPage(1);
    }

    useEffect(() => {
        let cancelled = false;
        const fetchMods = async () => {
            try {
                setIsLoading(true);
                setError(null);

                // Categories facet implicitly scopes project type per loader.
                const facets: string[][] = [];
                selectedLoaders.forEach((loader) => facets.push([`categories:${loader}`]));
                selectedVersions.forEach((version) => facets.push([`versions:${version}`]));
                facets.push(['server_side:required', 'server_side:optional']);

                const { data, total } = await ModrinthService.searchMods({
                    query: searchQuery || undefined,
                    facets,
                    limit: PAGE_SIZE,
                    offset: (page - 1) * PAGE_SIZE,
                    index: 'relevance',
                });

                if (cancelled) return;
                const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
                if (page > lastPage) {
                    setPage(lastPage);
                    return;
                }
                setResults({ mods: data, total, page });
            } catch (err) {
                if (!cancelled) {
                    setError('Failed to load mods. Please try again later.');
                    toast.error(err instanceof Error ? err.message : 'Failed to fetch mods');
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };

        void fetchMods();
        return () => {
            cancelled = true;
        };
    }, [selectedLoaders, selectedVersions, searchQuery, page, retry]);

    return (
        <div ref={list} aria-busy={isLoading} className='scroll-mt-4'>
            {isLoading && (
                <div role='status' className='flex items-center justify-center gap-2 px-4 py-4 text-sm text-zinc-400'>
                    <Spinner size='small' />
                    {mods.length > 0 ? 'Updating search results… Previous results are shown.' : 'Loading mods…'}
                </div>
            )}
            {error && (
                <div role='alert' className='px-4 py-4 text-center text-sm'>
                    <p className='text-red-400'>{error}</p>
                    <button type='button' className='mt-2 underline' onClick={() => setRetry((n) => n + 1)}>
                        Retry
                    </button>
                    {mods.length > 0 && <p className='mt-1 text-zinc-400'>Previous results are shown.</p>}
                </div>
            )}
            {!isLoading && !error && mods.length === 0 && (
                <div className='flex flex-col items-center justify-center py-16 px-4'>
                    <div className='w-14 h-14 mb-4 rounded-full bg-[#ffffff08] flex items-center justify-center'>
                        <Box width={22} height={22} className='text-zinc-400' fill='currentColor' />
                    </div>
                    <h3 className='text-base font-medium text-zinc-200'>No mods found</h3>
                    <p className='text-sm text-zinc-400 mt-1 max-w-sm text-center'>
                        Try adjusting your filters or search terms.
                    </p>
                </div>
            )}
            <div inert={isLoading}>
                <Pagination
                    footerClassName='flex-wrap border-t border-[#ffffff08] px-4 py-3'
                    data={{
                        items: mods,
                        pagination: {
                            currentPage: results.page,
                            perPage: PAGE_SIZE,
                            total,
                            totalPages: Math.ceil(total / PAGE_SIZE),
                            count: mods.length,
                        },
                    }}
                    onPageSelect={(next) => {
                        list.current?.scrollIntoView({ block: 'start' });
                        if (next === page) setRetry((n) => n + 1);
                        setPage(next);
                    }}
                >
                    {({ items }) => (
                        <div className='divide-y divide-[#ffffff08]'>
                            {items.map((mod) => (
                                <ModCard key={mod.id} mod={mod} />
                            ))}
                        </div>
                    )}
                </Pagination>
            </div>
        </div>
    );
};

// Modified by Crabodactyl.
import { Box } from '@gravity-ui/icons';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import Spinner from '@/components/elements/Spinner';

import { ModCard } from './ModCard';
import { ModrinthService, useGlobalStateContext } from './config';

export const ModList = () => {
    const { mods, setMods, selectedLoaders, selectedVersions, searchQuery } = useGlobalStateContext();
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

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

                const { data } = await ModrinthService.searchMods({
                    query: searchQuery || undefined,
                    facets,
                    limit: 20,
                    offset: 0,
                    index: 'relevance',
                });

                if (!cancelled) setMods(data);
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
    }, [selectedLoaders, selectedVersions, searchQuery, setMods]);

    return (
        <div aria-busy={isLoading}>
            {isLoading && (
                <div role='status' className='flex items-center justify-center gap-2 px-4 py-4 text-sm text-zinc-400'>
                    <Spinner size='small' />
                    {mods.length > 0 ? 'Updating search results… Previous results are shown.' : 'Loading mods…'}
                </div>
            )}
            {error && (
                <div role='alert' className='px-4 py-4 text-center text-sm'>
                    <p className='text-red-400'>{error}</p>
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
            <div inert={isLoading || !!error} className='divide-y divide-[#ffffff08]'>
                {mods.map((mod) => (
                    <ModCard key={mod.id} mod={mod} />
                ))}
            </div>
        </div>
    );
};

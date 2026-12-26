// Modified by Crabodactyl.
import debounce from 'debounce';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/elements/DropdownMenu';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ModrinthLogo from '@/components/elements/ModrinthLogo';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';

import InstalledList from './InstalledList';
import { ModList } from './ModList';
import { GlobalStateProvider, ModrinthService, appVersion, useGlobalStateContext } from './config';
import { InstalledStateProvider, useInstalledState } from './installedState';
import { useInstallMod } from './useInstallMod';

type ModrinthTab = 'browse' | 'installed';

const formatLoaderName = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ModrinthContainerInner = () => {
    const { updateGameVersions, updateLoaders } = useGlobalStateContext();
    const { refresh: refreshInstalledState } = useInstalledState();
    const [isInitialized, setIsInitialized] = useState(false);
    const [tab, setTab] = useState<ModrinthTab>('browse');

    // Re-read the manifest when returning to Browse — installs/updates made
    // from the Installed tab (and its disk reconcile) change it. The provider
    // itself covers the initial load, so skip the first render.
    const tabSeen = useRef(false);
    useEffect(() => {
        if (!tabSeen.current) {
            tabSeen.current = true;
            return;
        }
        if (tab === 'browse') void refreshInstalledState();
    }, [tab, refreshInstalledState]);

    useEffect(() => {
        if (isInitialized) return;
        let cancelled = false;
        (async () => {
            const ok = await ModrinthService.init(appVersion);
            if (cancelled) return;
            if (!ok) {
                toast.error('Failed to initialize Modrinth API');
                return;
            }
            try {
                const [loaderResponse, versionResponse] = await Promise.all([
                    ModrinthService.fetchLoaders(),
                    ModrinthService.fetchGameVersions(),
                ]);
                if (cancelled) return;
                updateLoaders(loaderResponse.data);
                updateGameVersions(versionResponse.data);
                setIsInitialized(true);
            } catch (error) {
                if (cancelled) return;
                toast.error(error instanceof Error ? error.message : 'Failed to fetch initial data');
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isInitialized, updateLoaders, updateGameVersions]);

    return (
        <ServerContentBlock title={'Plugins & Mods'}>
            <MainPageHeader
                direction='column'
                title={'Plugins & Mods'}
                titleChildren={
                    // Sliding highlight, same pattern as the database-type switcher
                    // in DatabasesContainer's create modal.
                    <div className='relative inline-flex rounded-lg border border-[#ffffff15] bg-[#ffffff0d] p-0.5'>
                        <span
                            aria-hidden
                            className='absolute top-0.5 bottom-0.5 rounded-md bg-[#ffffff14] pointer-events-none'
                            style={{
                                width: 'calc(50% - 2px)',
                                left: tab === 'browse' ? '2px' : '50%',
                                transition: 'left 260ms cubic-bezier(0.34, 1.4, 0.64, 1)',
                            }}
                        />
                        {(['browse', 'installed'] as const).map((t) => (
                            <button
                                key={t}
                                type='button'
                                onClick={() => setTab(t)}
                                className={`relative z-10 flex-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                                    tab === t ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                            >
                                {t === 'browse' ? 'Browse' : 'Installed'}
                            </button>
                        ))}
                    </div>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Browse and install mods or plugins from Modrinth straight onto your server.
                </p>
            </MainPageHeader>

            {tab === 'browse' ? (
                <BrowseView />
            ) : (
                <div className='border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
                    <InstalledList />
                </div>
            )}

            <p className='mt-3 px-1 text-[11px] text-zinc-500 flex items-center gap-1.5'>
                <ModrinthLogo width={12} height={12} fill='currentColor' className='opacity-70' />
                Powered by Modrinth
            </p>
        </ServerContentBlock>
    );
};

const BrowseView = () => {
    const {
        loaders,
        gameVersions,
        selectedLoaders,
        selectedVersions,
        searchQuery,
        setSelectedLoaders,
        setSelectedVersions,
        setSearchQuery,
    } = useGlobalStateContext();
    const { autoLoaders, autoVersion } = useInstallMod();

    // One-shot so the user clearing the filter doesn't get it reapplied.
    const [autoApplied, setAutoApplied] = useState(false);

    useEffect(() => {
        if (autoApplied) return;
        if (loaders.length === 0 || gameVersions.length === 0) return;

        const validLoaders = autoLoaders.filter((id) => loaders.some((l) => l.id === id));
        if (selectedLoaders.length === 0 && validLoaders.length > 0) {
            setSelectedLoaders(validLoaders);
        }
        if (selectedVersions.length === 0 && autoVersion && gameVersions.some((v) => v.id === autoVersion)) {
            setSelectedVersions([autoVersion]);
        }
        setAutoApplied(true);
    }, [
        autoApplied,
        loaders,
        gameVersions,
        autoLoaders,
        autoVersion,
        selectedLoaders,
        selectedVersions,
        setSelectedLoaders,
        setSelectedVersions,
    ]);

    const [searchTerm, setSearchTerm] = useState(searchQuery);
    const debouncedSetSearchTerm = useCallback(
        debounce((value: string) => {
            setSearchQuery(value);
        }, 400),
        [setSearchQuery],
    );

    useEffect(() => {
        setSearchTerm(searchQuery);
    }, [searchQuery]);

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setSearchTerm(value);
        debouncedSetSearchTerm(value);
    };

    const clearAllFilters = () => {
        setSelectedLoaders([]);
        setSelectedVersions([]);
        setSearchTerm('');
        setSearchQuery('');
    };

    const hasActiveFilters = selectedLoaders.length > 0 || selectedVersions.length > 0 || searchQuery.length > 0;

    const isLoading = loaders.length === 0 && gameVersions.length === 0;

    return (
        <div className='border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
            {/* Toolbar strip — same treatment as the Backups / Installed list headers. */}
            <div className='flex flex-col md:flex-row gap-2 px-4 py-2.5 border-b border-[#ffffff08] bg-[#ffffff03]'>
                <div className='relative flex-1'>
                    <svg
                        xmlns='http://www.w3.org/2000/svg'
                        fill='none'
                        viewBox='0 0 24 24'
                        strokeWidth={1.5}
                        stroke='currentColor'
                        aria-hidden
                        className='w-4 h-4 absolute top-1/2 -translate-y-1/2 left-3 text-zinc-400 pointer-events-none'
                    >
                        <path
                            strokeLinecap='round'
                            strokeLinejoin='round'
                            d='m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z'
                        />
                    </svg>
                    <input
                        type='text'
                        placeholder={isLoading ? 'Loading…' : 'Search Modrinth…'}
                        value={searchTerm}
                        onChange={handleSearchChange}
                        disabled={isLoading}
                        className='w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#ffffff0d] border border-[#ffffff15] text-sm text-zinc-100 placeholder-zinc-500 focus:outline-hidden transition-colors'
                    />
                </div>

                <FilterDropdown
                    label='Loader'
                    options={loaders.map((l) => ({
                        id: l.id,
                        label: formatLoaderName(l.name || l.id),
                        icon: l.icon,
                    }))}
                    selected={selectedLoaders}
                    onChange={setSelectedLoaders}
                    disabled={isLoading || loaders.length === 0}
                />

                <FilterDropdown
                    label='Version'
                    options={gameVersions
                        .filter((v) => v.type === 'release')
                        .slice(0, 60)
                        .map((v) => ({ id: v.id, label: v.name }))}
                    selected={selectedVersions}
                    onChange={setSelectedVersions}
                    disabled={isLoading || gameVersions.length === 0}
                />
            </div>

            {hasActiveFilters && (
                <div className='flex flex-wrap items-center gap-2 text-xs px-4 py-2 border-b border-[#ffffff08]'>
                    {selectedLoaders.map((id) => {
                        const loader = loaders.find((l) => l.id === id);
                        return (
                            <FilterChip
                                key={`loader-${id}`}
                                label={formatLoaderName(loader?.name || id)}
                                icon={loader?.icon}
                                onRemove={() => setSelectedLoaders(selectedLoaders.filter((x) => x !== id))}
                            />
                        );
                    })}
                    {selectedVersions.map((v) => (
                        <FilterChip
                            key={`version-${v}`}
                            label={v}
                            onRemove={() => setSelectedVersions(selectedVersions.filter((x) => x !== v))}
                        />
                    ))}
                    {searchQuery && (
                        <FilterChip
                            label={`"${searchQuery}"`}
                            onRemove={() => {
                                setSearchTerm('');
                                setSearchQuery('');
                            }}
                        />
                    )}
                    <button
                        type='button'
                        onClick={clearAllFilters}
                        className='text-zinc-400 hover:text-zinc-200 cursor-pointer px-2 py-0.5 transition-colors'
                    >
                        Clear all
                    </button>
                </div>
            )}

            {autoApplied ? (
                <ModList key={JSON.stringify([searchQuery, selectedLoaders, selectedVersions])} />
            ) : (
                <div className='flex items-center justify-center py-16'>
                    <Spinner />
                </div>
            )}
        </div>
    );
};

interface FilterOption {
    id: string;
    label: string;
    icon?: string;
}

const FilterDropdown = ({
    label,
    options,
    selected,
    onChange,
    disabled,
}: {
    label: string;
    options: FilterOption[];
    selected: string[];
    onChange: (next: string[]) => void;
    disabled?: boolean;
}) => {
    const [query, setQuery] = useState('');
    const filtered = useMemo(() => {
        if (!query) return options;
        const q = query.toLowerCase();
        return options.filter((o) => o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q));
    }, [options, query]);

    const toggle = (id: string) => {
        if (selected.includes(id)) {
            onChange(selected.filter((x) => x !== id));
        } else {
            onChange([...selected, id]);
        }
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type='button'
                    disabled={disabled}
                    className='inline-flex items-center justify-between gap-2 min-w-32 px-3 py-1.5 rounded-lg border border-[#ffffff15] bg-[#ffffff0d] hover:bg-[#ffffff14] hover:border-[#ffffff20] transition-colors text-sm font-medium text-zinc-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
                >
                    <span>
                        {label}
                        {selected.length > 0 && <span className='ml-1.5 text-xs text-brand'>{selected.length}</span>}
                    </span>
                    <svg aria-hidden viewBox='0 0 12 12' className='w-3 h-3 text-zinc-400' fill='currentColor'>
                        <path
                            d='M3 5l3 3 3-3'
                            stroke='currentColor'
                            strokeWidth={1.5}
                            fill='none'
                            strokeLinecap='round'
                            strokeLinejoin='round'
                        />
                    </svg>
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align='end'
                className='w-64 max-h-80 overflow-hidden flex flex-col bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-0'
            >
                <div className='p-2 border-b border-[#ffffff10]'>
                    <input
                        type='text'
                        placeholder={`Search ${label.toLowerCase()}…`}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        autoFocus
                        className='w-full px-2 py-1.5 rounded-md bg-[#ffffff0d] border border-[#ffffff12] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-hidden'
                    />
                </div>
                <div className='overflow-y-auto py-1'>
                    {filtered.length === 0 ? (
                        <div className='px-3 py-4 text-xs text-zinc-500 text-center'>No matches</div>
                    ) : (
                        filtered.map((option) => {
                            const isSelected = selected.includes(option.id);
                            return (
                                <button
                                    key={option.id}
                                    type='button'
                                    onClick={() => toggle(option.id)}
                                    className='w-full flex items-center gap-2 px-3 py-1.5 text-sm text-zinc-200 hover:bg-[#ffffff10] transition-colors cursor-pointer text-left'
                                >
                                    <span
                                        aria-hidden
                                        className={`w-3.5 h-3.5 shrink-0 rounded border flex items-center justify-center transition-colors ${
                                            isSelected ? 'bg-brand border-brand' : 'border-zinc-600'
                                        }`}
                                    >
                                        {isSelected && (
                                            <svg
                                                viewBox='0 0 12 12'
                                                className='w-2.5 h-2.5 text-white'
                                                fill='none'
                                                stroke='currentColor'
                                                strokeWidth={2.5}
                                            >
                                                <path
                                                    d='M2.5 6.5L5 9l4.5-5'
                                                    strokeLinecap='round'
                                                    strokeLinejoin='round'
                                                />
                                            </svg>
                                        )}
                                    </span>
                                    {option.icon && <LoaderIcon svg={option.icon} className='w-4 h-4 shrink-0' />}
                                    <span className='flex-1 truncate'>{option.label}</span>
                                </button>
                            );
                        })
                    )}
                </div>
                {selected.length > 0 && (
                    <button
                        type='button'
                        onClick={() => onChange([])}
                        className='border-t border-[#ffffff10] px-3 py-2 text-xs text-zinc-400 hover:text-zinc-100 hover:bg-[#ffffff08] transition-colors cursor-pointer text-left'
                    >
                        Clear {selected.length} selected
                    </button>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

const FilterChip = ({ label, icon, onRemove }: { label: string; icon?: string; onRemove: () => void }) => (
    <span className='inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#ffffff0d] border border-[#ffffff15] text-zinc-200'>
        {icon && <LoaderIcon svg={icon} className='w-3.5 h-3.5 shrink-0' />}
        {label}
        <button
            type='button'
            onClick={onRemove}
            className='text-zinc-500 hover:text-zinc-100 transition-colors cursor-pointer'
            aria-label={`Remove ${label} filter`}
        >
            ×
        </button>
    </span>
);

// Lightweight, dependency-free allowlist-style sanitizer for SVG markup coming
// from a semi-trusted third-party source (Modrinth) served over HTTPS. We render
// the loader icons inline (dangerouslySetInnerHTML) so that `fill="currentColor"`
// and CSS sizing inherit from the parent; sanitizing here is defense-in-depth in
// case a compromised or MITM'd response tries to smuggle in script-execution
// vectors. This is intentionally narrow (not a full HTML sanitizer): it strips
// <script>/<foreignObject> blocks, inline on*= event handlers, and javascript:
// URIs in href/xlink:href.
const sanitizeSvg = (svg: string): string =>
    svg
        // Remove <script>...</script> blocks and any stray opening/closing/self-closing script tags.
        .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
        .replace(/<\/?script\b[^>]*>/gi, '')
        // Remove <foreignObject>...</foreignObject> blocks (can embed arbitrary HTML).
        .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject\s*>/gi, '')
        .replace(/<\/?foreignObject\b[^>]*>/gi, '')
        // Strip inline event handler attributes (onload=, onclick=, ...).
        .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        // Neutralize javascript: URIs in href / xlink:href attributes.
        .replace(
            /((?:xlink:)?href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|\s*javascript:[^\s>]+)/gi,
            '$1=""',
        );

const LoaderIcon = ({ svg, className }: { svg: string; className?: string }) => {
    if (!svg) return null;
    return (
        <span
            aria-hidden
            className={`inline-flex items-center justify-center text-zinc-300 [&_svg]:w-full [&_svg]:h-full ${className || ''}`}
            dangerouslySetInnerHTML={{ __html: sanitizeSvg(svg) }}
        />
    );
};

const ModrinthContainer = () => (
    <GlobalStateProvider>
        <InstalledStateProvider>
            <ModrinthContainerInner />
        </InstalledStateProvider>
    </GlobalStateProvider>
);

export default ModrinthContainer;

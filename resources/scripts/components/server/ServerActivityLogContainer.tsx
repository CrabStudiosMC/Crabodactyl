// Modified by Crabodactyl.
import { ArrowDownToLine, ChevronDown, ClockArrowRotateLeft, Funnel, Magnifier, Xmark } from '@gravity-ui/icons';
import { useEffect, useMemo, useState } from 'react';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import ActivityLogEntry from '@/components/elements/activity/ActivityLogEntry';
import PaginationFooter from '@/components/elements/table/PaginationFooter';

import { ActivityLogFilters } from '@/api/account/activity';
import { useActivityLogs } from '@/api/server/activity';

import { useFlashKey } from '@/plugins/useFlash';
import useLocationHash from '@/plugins/useLocationHash';

const inputBase =
    'w-full px-3 py-2 rounded-lg bg-[#181818] border border-[#ffffff14] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-brand transition-colors min-h-[2.5rem]';

const triggerBase =
    'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#181818] border border-[#ffffff14] hover:border-[#ffffff25] transition-colors cursor-pointer text-sm text-zinc-100 min-h-[2.5rem]';

const menuContentClass =
    '[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5 max-h-[40vh] overflow-y-auto';

const TIME_RANGES = [
    { value: 'all', label: 'All time' },
    { value: '1h', label: 'Last hour' },
    { value: '24h', label: 'Last 24 hours' },
    { value: '7d', label: 'Last 7 days' },
    { value: '30d', label: 'Last 30 days' },
];

const ServerActivityLogContainer = () => {
    const { hash } = useLocationHash();
    const { clearAndAddHttpError } = useFlashKey('server:activity');
    const [filters, setFilters] = useState<ActivityLogFilters>({ page: 1, sorts: { timestamp: -1 } });
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedEventType, setSelectedEventType] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [dateRange, setDateRange] = useState('all');

    const { data, isValidating, error } = useActivityLogs(filters, {
        revalidateOnMount: true,
        revalidateOnFocus: false,
    });

    const eventTypes = useMemo(() => {
        if (!data?.items) return [];
        const types = [...new Set(data.items.map((item) => item.event))];
        return types.sort();
    }, [data?.items]);

    const filteredData = useMemo(() => {
        if (!data?.items) return data;
        let filtered = data.items;

        if (searchTerm) {
            const q = searchTerm.toLowerCase();
            filtered = filtered.filter(
                (item) =>
                    item.event.toLowerCase().includes(q) ||
                    item.ip?.toLowerCase().includes(q) ||
                    item.relationships.actor?.username?.toLowerCase().includes(q) ||
                    JSON.stringify(item.properties).toLowerCase().includes(q),
            );
        }
        if (selectedEventType) {
            filtered = filtered.filter((item) => item.event === selectedEventType);
        }
        if (dateRange !== 'all') {
            const now = new Date();
            const cutoff = new Date();
            switch (dateRange) {
                case '1h':
                    cutoff.setHours(now.getHours() - 1);
                    break;
                case '24h':
                    cutoff.setDate(now.getDate() - 1);
                    break;
                case '7d':
                    cutoff.setDate(now.getDate() - 7);
                    break;
                case '30d':
                    cutoff.setDate(now.getDate() - 30);
                    break;
            }
            filtered = filtered.filter((item) => new Date(item.timestamp) >= cutoff);
        }

        return { ...data, items: filtered };
    }, [data, searchTerm, selectedEventType, dateRange]);

    const exportLogs = () => {
        if (!filteredData?.items) return;
        const csvContent = [
            ['Timestamp', 'Event', 'Actor', 'IP Address', 'Properties'].join(','),
            ...filteredData.items.map((item) =>
                [
                    new Date(item.timestamp).toISOString(),
                    item.event,
                    item.relationships.actor?.username || 'System',
                    item.ip || '',
                    JSON.stringify(item.properties).replace(/"/g, '""'),
                ]
                    .map((field) => `"${field}"`)
                    .join(','),
            ),
        ].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `server-activity-log-${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
    };

    const clearAllFilters = () => {
        setFilters((value) => ({ ...value, filters: {} }));
        setSearchTerm('');
        setSelectedEventType('');
        setDateRange('all');
    };

    const hasActiveFilters = !!(
        filters.filters?.event ||
        filters.filters?.ip ||
        searchTerm ||
        selectedEventType ||
        dateRange !== 'all'
    );

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey) {
                if (e.key === 'f') {
                    e.preventDefault();
                    setShowFilters((v) => !v);
                } else if (e.key === 'e') {
                    e.preventDefault();
                    exportLogs();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [filteredData]);

    useEffect(() => {
        setFilters((value) => ({ ...value, filters: { ip: hash.ip, event: hash.event } }));
    }, [hash]);

    useEffect(() => {
        clearAndAddHttpError(error);
    }, [error]);

    return (
        <ServerContentBlock title={'Activity Log'}>
            <FlashMessageRender byKey={'server:activity'} />

            <MainPageHeader
                direction='column'
                title={'Activity Log'}
                titleChildren={
                    <div className='flex gap-2 items-center'>
                        <ActionButton
                            variant='secondary'
                            size='sm'
                            onClick={() => setShowFilters((v) => !v)}
                            title='Toggle Filters (Ctrl+F)'
                            className='flex items-center gap-1.5'
                        >
                            <Funnel width={14} height={14} fill='currentColor' />
                            Filters
                            {hasActiveFilters && <span className='w-1.5 h-1.5 bg-brand rounded-full' aria-hidden />}
                        </ActionButton>
                        <ActionButton
                            variant='secondary'
                            size='sm'
                            onClick={exportLogs}
                            disabled={!filteredData?.items?.length}
                            title='Export CSV (Ctrl+E)'
                            className='flex items-center gap-1.5'
                        >
                            <ArrowDownToLine width={14} height={14} fill='currentColor' />
                            Export
                        </ActionButton>
                    </div>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Monitor server activity, filter events by type or time, and export logs for auditing.
                </p>
            </MainPageHeader>

            <div className='flex flex-col gap-4'>
                {showFilters && (
                    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
                        <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                            <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Filters</h3>
                            {hasActiveFilters && (
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    onClick={clearAllFilters}
                                    className='flex items-center gap-1.5'
                                >
                                    <Xmark width={14} height={14} fill='currentColor' />
                                    Clear
                                </ActionButton>
                            )}
                        </div>
                        <div className='px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-3'>
                            <div className='flex flex-col gap-1.5'>
                                <label className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
                                    Search
                                </label>
                                <div className='relative'>
                                    <Magnifier
                                        width={14}
                                        height={14}
                                        fill='currentColor'
                                        className='absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none'
                                    />
                                    <input
                                        type='text'
                                        placeholder='Event, IP, user…'
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className={`${inputBase} pl-9`}
                                    />
                                </div>
                            </div>

                            <div className='flex flex-col gap-1.5'>
                                <label className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
                                    Event Type
                                </label>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <button type='button' className={triggerBase}>
                                            <span className='truncate text-left'>
                                                {selectedEventType || 'All events'}
                                            </span>
                                            <ChevronDown
                                                width={14}
                                                height={14}
                                                fill='currentColor'
                                                className='shrink-0 opacity-60'
                                            />
                                        </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent className={menuContentClass} sideOffset={6}>
                                        <DropdownMenuRadioGroup
                                            value={selectedEventType}
                                            onValueChange={setSelectedEventType}
                                        >
                                            <DropdownMenuRadioItem value='' className='cursor-pointer'>
                                                All events
                                            </DropdownMenuRadioItem>
                                            {eventTypes.map((type) => (
                                                <DropdownMenuRadioItem
                                                    key={type}
                                                    value={type}
                                                    className='cursor-pointer font-mono text-xs'
                                                >
                                                    {type}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>

                            <div className='flex flex-col gap-1.5'>
                                <label className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
                                    Time Range
                                </label>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <button type='button' className={triggerBase}>
                                            <span className='truncate text-left'>
                                                {TIME_RANGES.find((r) => r.value === dateRange)?.label ?? 'All time'}
                                            </span>
                                            <ChevronDown
                                                width={14}
                                                height={14}
                                                fill='currentColor'
                                                className='shrink-0 opacity-60'
                                            />
                                        </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent className={menuContentClass} sideOffset={6}>
                                        <DropdownMenuRadioGroup value={dateRange} onValueChange={setDateRange}>
                                            {TIME_RANGES.map((r) => (
                                                <DropdownMenuRadioItem
                                                    key={r.value}
                                                    value={r.value}
                                                    className='cursor-pointer'
                                                >
                                                    {r.label}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    </div>
                )}

                <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm overflow-hidden'>
                    <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                        <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Events</h3>
                        {filteredData?.items?.length ? (
                            <span className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border border-[#ffffff12] bg-[#ffffff05] text-zinc-400'>
                                {filteredData.items.length} {filteredData.items.length === 1 ? 'event' : 'events'}
                            </span>
                        ) : null}
                    </div>

                    {!data && isValidating ? (
                        <div className='py-12'>
                            <Spinner centered />
                        </div>
                    ) : !filteredData?.items?.length ? (
                        <div className='px-5 py-14 text-center'>
                            <div className='w-12 h-12 mx-auto mb-3 rounded-full bg-[#ffffff08] flex items-center justify-center'>
                                <ClockArrowRotateLeft
                                    width={18}
                                    height={18}
                                    fill='currentColor'
                                    className='text-zinc-500'
                                />
                            </div>
                            <h3 className='text-base font-semibold text-zinc-100'>
                                {hasActiveFilters ? 'No matching activity' : 'No activity yet'}
                            </h3>
                            <p className='text-sm text-zinc-400 mt-1 max-w-md mx-auto leading-relaxed'>
                                {hasActiveFilters
                                    ? "Try adjusting your filters or search terms to find what you're looking for."
                                    : 'Activity appears here as actions are taken on the server.'}
                            </p>
                            {hasActiveFilters && (
                                <div className='mt-4 flex gap-2 justify-center'>
                                    <ActionButton variant='secondary' size='sm' onClick={clearAllFilters}>
                                        Clear filters
                                    </ActionButton>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div>
                            {filteredData.items.map((activity) => (
                                <ActivityLogEntry key={activity.id} activity={activity}>
                                    <span />
                                </ActivityLogEntry>
                            ))}
                        </div>
                    )}
                </div>

                {data && data.pagination.totalPages > 1 && (
                    <PaginationFooter
                        pagination={data.pagination}
                        onPageSelect={(page) => setFilters((value) => ({ ...value, page }))}
                    />
                )}
            </div>
        </ServerContentBlock>
    );
};

export default ServerActivityLogContainer;

// Modified by Crabodactyl.
import { ArrowDownToLine, ClockArrowRotateLeft, Funnel, Magnifier, Xmark } from '@gravity-ui/icons';
import { useEffect, useMemo, useState } from 'react';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import Select from '@/components/elements/Select';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import ActivityLogEntry from '@/components/elements/activity/ActivityLogEntry';
import { Input } from '@/components/elements/inputs';
import PaginationFooter from '@/components/elements/table/PaginationFooter';

import { ActivityLogFilters } from '@/api/account/activity';
import { useActivityLogs } from '@/api/server/activity';

import { useFlashKey } from '@/plugins/useFlash';
import useLocationHash from '@/plugins/useLocationHash';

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

    // Extract unique event types for filter dropdown
    const eventTypes = useMemo(() => {
        if (!data?.items) return [];
        const types = [...new Set(data.items.map((item) => item.event))];
        return types.sort();
    }, [data?.items]);

    // Filter data based on search term and event type
    const filteredData = useMemo(() => {
        if (!data?.items) return data;

        let filtered = data.items;

        if (searchTerm) {
            filtered = filtered.filter(
                (item) =>
                    item.event.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    item.ip?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    item.relationships.actor?.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    JSON.stringify(item.properties).toLowerCase().includes(searchTerm.toLowerCase()),
            );
        }

        if (selectedEventType) {
            filtered = filtered.filter((item) => item.event === selectedEventType);
        }

        // Apply date range filtering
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

    const hasActiveFilters =
        filters.filters?.event || filters.filters?.ip || searchTerm || selectedEventType || dateRange !== 'all';

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey) {
                switch (e.key) {
                    case 'f':
                        e.preventDefault();
                        setShowFilters(!showFilters);
                        break;
                    case 'e':
                        e.preventDefault();
                        exportLogs();
                        break;
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showFilters]);

    useEffect(() => {
        setFilters((value) => ({ ...value, filters: { ip: hash.ip, event: hash.event } }));
    }, [hash]);

    useEffect(() => {
        clearAndAddHttpError(error);
    }, [error]);

    return (
        <ServerContentBlock title={'Activity Log'}>
            <div className='w-full h-full min-h-full flex-1 flex flex-col px-2 sm:px-0'>
                <FlashMessageRender byKey={'server:activity'} />

                <div className='mb-3 sm:mb-4'>
                    <MainPageHeader
                        direction='column'
                        title={'Activity Log'}
                        titleChildren={
                            <div className='flex gap-2 items-center flex-wrap'>
                                <ActionButton
                                    variant='secondary'
                                    onClick={() => setShowFilters(!showFilters)}
                                    className='flex items-center gap-2'
                                    title='Toggle Filters (Ctrl+F)'
                                >
                                    <Funnel width={22} height={22} className='w-4 h-4' fill='currentColor' />
                                    Filters
                                    {hasActiveFilters && <span className='w-2 h-2 bg-brand rounded-full'></span>}
                                </ActionButton>
                                <ActionButton
                                    variant='secondary'
                                    onClick={exportLogs}
                                    disabled={!filteredData?.items?.length}
                                    className='flex items-center gap-2'
                                    title='Export CSV (Ctrl+E)'
                                >
                                    <ArrowDownToLine width={22} height={22} className='w-4 h-4' fill='currentColor' />
                                    Export
                                </ActionButton>
                            </div>
                        }
                    >
                        <p className='text-sm text-neutral-400 leading-relaxed'>
                            Monitor all server activity and track user actions. Filter events, search for specific
                            activities, and export logs for audit purposes.
                        </p>
                    </MainPageHeader>
                </div>

                {showFilters && (
                    <div className='mb-3 sm:mb-4'>
                        <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl p-4 hover:border-[#ffffff20] transition-all duration-150 shadow-sm'>
                            <div className='flex items-center gap-2 mb-4'>
                                <div className='w-5 h-5 rounded-lg bg-[#ffffff11] flex items-center justify-center'>
                                    <Funnel
                                        width={22}
                                        height={22}
                                        className='w-2.5 h-2.5 text-zinc-400'
                                        fill='currentColor'
                                    />
                                </div>
                                <h3 className='text-base font-semibold text-zinc-100'>Filters</h3>
                            </div>

                            <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'>
                                <div>
                                    <label className='block text-sm font-medium text-zinc-300 mb-2'>Search</label>
                                    <div className='relative'>
                                        <Magnifier
                                            width={22}
                                            height={22}
                                            className='absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-zinc-400 pointer-events-none z-10'
                                            fill='currentColor'
                                        />
                                        <Input.Text
                                            type='text'
                                            placeholder='Search events, IPs, users...'
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            style={{ paddingLeft: '2.5rem' }}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className='block text-sm font-medium text-zinc-300 mb-2'>Event Type</label>
                                    <Select
                                        value={selectedEventType}
                                        onChange={(e) => setSelectedEventType(e.target.value)}
                                        className='w-full px-3 py-2 bg-zinc-800 border border-zinc-600 rounded-lg text-zinc-100 focus:border-brand focus:ring-1 focus:ring-brand hover:border-zinc-500 transition-colors duration-150'
                                    >
                                        <option value='' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            All Events
                                        </option>
                                        {eventTypes.map((type) => (
                                            <option
                                                key={type}
                                                value={type}
                                                style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}
                                            >
                                                {type}
                                            </option>
                                        ))}
                                    </Select>
                                </div>

                                <div>
                                    <label className='block text-sm font-medium text-zinc-300 mb-2'>Time Range</label>
                                    <Select
                                        value={dateRange}
                                        onChange={(e) => setDateRange(e.target.value)}
                                        className='w-full px-3 py-2 bg-zinc-800 border border-zinc-600 rounded-lg text-zinc-100 focus:border-brand focus:ring-1 focus:ring-brand hover:border-zinc-500 transition-colors duration-150'
                                    >
                                        <option value='all' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            All Time
                                        </option>
                                        <option value='1h' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            Last Hour
                                        </option>
                                        <option value='24h' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            Last 24 Hours
                                        </option>
                                        <option value='7d' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            Last 7 Days
                                        </option>
                                        <option value='30d' style={{ backgroundColor: '#27272a', color: '#f4f4f5' }}>
                                            Last 30 Days
                                        </option>
                                    </Select>
                                </div>

                                <div className='flex items-end'>
                                    {hasActiveFilters && (
                                        <ActionButton
                                            variant='secondary'
                                            onClick={clearAllFilters}
                                            className='flex items-center gap-2 w-full'
                                        >
                                            <Xmark width={22} height={22} className='w-4 h-4' fill='currentColor' />
                                            Clear All Filters
                                        </ActionButton>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <div>
                    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl p-4 hover:border-[#ffffff20] transition-all duration-150 shadow-sm'>
                        <div className='flex items-center gap-2 mb-4'>
                            <div className='w-5 h-5 rounded-lg bg-[#ffffff11] flex items-center justify-center'>
                                <ClockArrowRotateLeft
                                    width={22}
                                    height={22}
                                    className=' text-zinc-400'
                                    fill='currentColor'
                                />
                            </div>
                            <h3 className='text-base font-semibold text-zinc-100'>Events</h3>
                            {filteredData?.items && (
                                <span className='text-sm text-zinc-400'>
                                    ({filteredData.items.length} {filteredData.items.length === 1 ? 'event' : 'events'})
                                </span>
                            )}
                        </div>

                        {!data && isValidating ? (
                            <Spinner centered />
                        ) : !filteredData?.items?.length ? (
                            <div className='text-center py-12'>
                                <ClockArrowRotateLeft
                                    width={22}
                                    height={22}
                                    className=' text-zinc-600 mb-4'
                                    fill='currentColor'
                                />
                                <h3 className='text-lg font-semibold text-zinc-300 mb-2'>
                                    {hasActiveFilters ? 'No Matching Activity' : 'No Server Activity Yet'}
                                </h3>
                                <p className='text-sm text-zinc-400 mb-4 max-w-lg mx-auto leading-relaxed'>
                                    {hasActiveFilters
                                        ? "Try adjusting your filters or search terms to find the activity you're looking for."
                                        : 'Server activity logs will appear here as you manage your server. Start your server or perform actions to see them here.'}
                                </p>
                                {hasActiveFilters && (
                                    <div className='flex gap-2 justify-center'>
                                        <ActionButton variant='secondary' onClick={clearAllFilters}>
                                            Clear All Filters
                                        </ActionButton>
                                        <ActionButton variant='secondary' onClick={() => setShowFilters(true)}>
                                            Adjust Filters
                                        </ActionButton>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className='divide-y divide-zinc-800/30'>
                                {filteredData.items.map((activity) => (
                                    <ActivityLogEntry key={activity.id} activity={activity}>
                                        <span />
                                    </ActivityLogEntry>
                                ))}
                            </div>
                        )}

                        {data && (
                            <div className='mt-4'>
                                <PaginationFooter
                                    pagination={data.pagination}
                                    onPageSelect={(page) => setFilters((value) => ({ ...value, page }))}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </ServerContentBlock>
    );
};

export default ServerActivityLogContainer;

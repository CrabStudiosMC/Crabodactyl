import { ClockArrowRotateLeft } from '@gravity-ui/icons';
import { useState } from 'react';
import useSWR from 'swr';

import Pagination from '@/components/elements/Pagination';
import Spinner from '@/components/elements/Spinner';
import ScheduleRunRow from '@/components/server/schedules/ScheduleRunRow';

import getScheduleRuns, { ScheduleRunsPage } from '@/api/server/schedules/getScheduleRuns';

interface Props {
    uuid: string;
    scheduleId: number;
    hasActiveRun: boolean;
}

const ScheduleRunsPanel = ({ uuid, scheduleId, hasActiveRun }: Props) => {
    const [page, setPage] = useState(1);

    const { data, error, isLoading } = useSWR<ScheduleRunsPage>(
        [uuid, scheduleId, 'runs', page],
        () => getScheduleRuns(uuid, scheduleId, page),
        {
            revalidateOnFocus: true,
            refreshInterval: hasActiveRun ? 2500 : 0,
            keepPreviousData: true,
        },
    );

    return (
        <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm overflow-hidden'>
            <div className='flex items-center justify-between gap-3 px-5 py-4 border-b border-[#ffffff08]'>
                <div className='flex items-center gap-2.5 min-w-0'>
                    <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                        <ClockArrowRotateLeft width={14} height={14} fill='currentColor' className='text-zinc-300' />
                    </div>
                    <h3 className='text-base font-semibold tracking-tight text-zinc-100 truncate'>Recent Runs</h3>
                </div>
                {data && data.pagination.total > 0 && (
                    <span className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border border-[#ffffff12] bg-[#ffffff05] text-zinc-400'>
                        {data.pagination.total} {data.pagination.total === 1 ? 'run' : 'runs'}
                    </span>
                )}
            </div>

            {isLoading && !data ? (
                <div className='py-10'>
                    <Spinner size='small' centered />
                </div>
            ) : error ? (
                <p className='px-5 py-8 text-sm text-zinc-400 text-center'>Could not load run history.</p>
            ) : !data || data.items.length === 0 ? (
                <div className='px-5 py-10 text-center'>
                    <div className='w-10 h-10 mx-auto mb-3 rounded-full bg-[#ffffff08] flex items-center justify-center'>
                        <ClockArrowRotateLeft width={16} height={16} fill='currentColor' className='text-zinc-500' />
                    </div>
                    <p className='text-sm text-zinc-300'>No runs yet</p>
                    <p className='text-xs text-zinc-500 mt-1'>
                        History will appear here after this schedule&apos;s first run.
                    </p>
                </div>
            ) : (
                <div className='px-3 pb-3'>
                    <Pagination data={data} onPageSelect={setPage}>
                        {({ items }) => (
                            <div>
                                {items.map((run) => (
                                    <ScheduleRunRow key={run.id} run={run} />
                                ))}
                            </div>
                        )}
                    </Pagination>
                </div>
            )}
        </div>
    );
};

export default ScheduleRunsPanel;

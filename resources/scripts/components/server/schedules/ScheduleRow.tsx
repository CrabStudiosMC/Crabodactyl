// Modified by Crabodactyl.
import { Calendar, ChevronDown, ChevronUp } from '@gravity-ui/icons';
import cronstrue from 'cronstrue';
import { format } from 'date-fns';

import { Schedule } from '@/api/server/schedules/getServerSchedules';

const statusStyles = (schedule: Schedule) => {
    if (schedule.activeRun !== null) return 'bg-blue-500/10 border-blue-500/20 text-blue-300';
    if (schedule.isActive) return 'bg-green-500/10 border-green-500/20 text-green-300';
    return 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400';
};

const statusLabel = (schedule: Schedule) =>
    schedule.activeRun !== null ? 'Processing' : schedule.isActive ? 'Active' : 'Inactive';

interface Props {
    schedule: Schedule;
    canReorder?: boolean;
    isFirst?: boolean;
    isLast?: boolean;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
}

const ScheduleRow = ({ schedule, canReorder = false, isFirst = false, isLast = false, onMoveUp, onMoveDown }: Props) => {
    const rawCron = `${schedule.cron.minute} ${schedule.cron.hour} ${schedule.cron.dayOfMonth} ${schedule.cron.month} ${schedule.cron.dayOfWeek}`;
    let cronHuman = rawCron;
    try {
        cronHuman = cronstrue.toString(rawCron, { use24HourTimeFormat: true });
    } catch {
        // fall back to raw expression
    }

    const lastRunFailed = schedule.lastRun?.status === 'failed';
    const lastRunTooltip = schedule.lastRun
        ? lastRunFailed && schedule.lastRun.errorMessage
            ? `Failed: ${schedule.lastRun.errorMessage}`
            : `${schedule.lastRun.status === 'failed' ? 'Failed' : 'Succeeded'} at ${schedule.lastRun.startedAt?.toLocaleString() ?? ''}`
        : undefined;

    return (
        <div className='flex flex-col md:flex-row md:items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-2 md:gap-0'>
            {/* Name + icon */}
            <div className='flex-1 min-w-0 pr-4 flex items-center gap-3'>
                {canReorder && (
                    <div className='shrink-0 flex flex-col justify-center -my-1'>
                        <button
                            type='button'
                            aria-label='Move schedule up'
                            title='Move up'
                            disabled={isFirst}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onMoveUp?.();
                            }}
                            className='p-0.5 text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:hover:text-zinc-500 transition-colors cursor-pointer disabled:cursor-default'
                        >
                            <ChevronUp width={14} height={14} fill='currentColor' />
                        </button>
                        <button
                            type='button'
                            aria-label='Move schedule down'
                            title='Move down'
                            disabled={isLast}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onMoveDown?.();
                            }}
                            className='p-0.5 text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:hover:text-zinc-500 transition-colors cursor-pointer disabled:cursor-default'
                        >
                            <ChevronDown width={14} height={14} fill='currentColor' />
                        </button>
                    </div>
                )}
                <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                    <Calendar width={14} height={14} fill='currentColor' className='text-zinc-400' />
                </div>
                <div className='min-w-0 flex items-center gap-2'>
                    <p className='text-sm font-medium text-zinc-100 truncate'>{schedule.name}</p>
                    {schedule.onlyWhenOnline && (
                        <span
                            title='Only runs while the server is online'
                            className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border bg-blue-500/10 border-blue-500/20 text-blue-300'
                        >
                            Online only
                        </span>
                    )}
                </div>
            </div>

            {/* Cron */}
            <div className='w-44 pr-4 hidden md:block text-xs text-zinc-300 truncate text-right' title={rawCron}>
                {cronHuman}
            </div>

            {/* Last run */}
            <div
                className='w-40 pr-4 hidden lg:block text-xs text-right'
                title={lastRunTooltip}
            >
                {schedule.lastRunAt ? (
                    <span className={lastRunFailed ? 'text-red-300' : 'text-zinc-300'}>
                        {format(schedule.lastRunAt, "MMM d 'at' h:mma")}
                    </span>
                ) : (
                    <span className='text-zinc-500'>Never</span>
                )}
            </div>

            {/* Next run */}
            <div className='w-40 pr-4 hidden lg:block text-xs text-zinc-300 text-right'>
                {schedule.nextRunAt ? format(schedule.nextRunAt, "MMM d 'at' h:mma") : <span className='text-zinc-500'>—</span>}
            </div>

            {/* Status */}
            <div className='w-24 shrink-0 flex justify-end'>
                <span
                    className={`inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded border ${statusStyles(schedule)}`}
                >
                    {statusLabel(schedule)}
                </span>
            </div>
        </div>
    );
};

export default ScheduleRow;

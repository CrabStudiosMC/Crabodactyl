// Modified by Crabodactyl.
import { Calendar } from '@gravity-ui/icons';
import { format } from 'date-fns';

import { Schedule } from '@/api/server/schedules/getServerSchedules';

const statusStyles = (schedule: Schedule) => {
    if (schedule.isProcessing) return 'bg-blue-500/10 border-blue-500/20 text-blue-300';
    if (schedule.isActive) return 'bg-green-500/10 border-green-500/20 text-green-300';
    return 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400';
};

const statusLabel = (schedule: Schedule) =>
    schedule.isProcessing ? 'Processing' : schedule.isActive ? 'Active' : 'Inactive';

const ScheduleRow = ({ schedule }: { schedule: Schedule }) => {
    const cronString = `${schedule.cron.minute} ${schedule.cron.hour} ${schedule.cron.dayOfMonth} ${schedule.cron.month} ${schedule.cron.dayOfWeek}`;

    return (
        <div className='flex flex-col md:flex-row md:items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-2 md:gap-0'>
            {/* Name + icon */}
            <div className='flex-1 min-w-0 pr-6 flex items-center gap-3'>
                <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                    <Calendar width={14} height={14} fill='currentColor' className='text-zinc-400' />
                </div>
                <div className='min-w-0'>
                    <p className='text-sm font-medium text-zinc-100 truncate'>{schedule.name}</p>
                    <p className='text-[11px] text-zinc-500 mt-0.5'>
                        Last run {schedule.lastRunAt ? format(schedule.lastRunAt, "MMM d 'at' h:mma") : 'never'}
                    </p>
                </div>
            </div>

            {/* Cron */}
            <div className='w-48 pr-6 hidden md:block font-mono text-xs text-zinc-300 truncate'>{cronString}</div>

            {/* Next run */}
            <div className='w-44 pr-6 hidden lg:block text-xs text-zinc-400 text-right'>
                {schedule.nextRunAt ? format(schedule.nextRunAt, "MMM d 'at' h:mma") : '—'}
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

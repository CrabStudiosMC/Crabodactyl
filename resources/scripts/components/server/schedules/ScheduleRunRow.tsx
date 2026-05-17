import { formatDistanceToNow } from 'date-fns';

import { ScheduleRun } from '@/api/server/schedules/getScheduleRuns';

const STATUS_STYLES: Record<ScheduleRun['status'], { dot: string; pill: string; label: string }> = {
    running: {
        dot: 'bg-blue-400 animate-pulse',
        pill: 'bg-blue-500/10 border-blue-500/20 text-blue-300',
        label: 'Processing',
    },
    success: {
        dot: 'bg-green-400',
        pill: 'bg-green-500/10 border-green-500/20 text-green-300',
        label: 'Success',
    },
    failed: {
        dot: 'bg-red-400',
        pill: 'bg-red-500/10 border-red-500/20 text-red-300',
        label: 'Failed',
    },
};

const ScheduleRunRow = ({ run }: { run: ScheduleRun }) => {
    const styles = STATUS_STYLES[run.status];
    const stamp = run.startedAt ?? new Date();
    const relative = formatDistanceToNow(stamp, { addSuffix: true });
    const absolute = stamp.toLocaleString();

    return (
        <div className='flex flex-col gap-1 px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors'>
            <div className='flex items-center gap-2.5'>
                <span
                    className={`inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border ${styles.pill}`}
                >
                    <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                    {styles.label}
                </span>
                <span className='text-[11px] uppercase tracking-wide text-zinc-500'>
                    {run.trigger === 'manual' ? 'Manual' : 'Cron'}
                </span>
                <span className='ml-auto text-xs text-zinc-400' title={absolute}>
                    {relative}
                </span>
            </div>
            {run.status === 'failed' && run.errorMessage && (
                <p className='text-xs text-red-300/80 truncate' title={run.errorMessage}>
                    {run.errorMessage}
                </p>
            )}
        </div>
    );
};

export default ScheduleRunRow;

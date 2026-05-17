import { ArrowsRotateRight, CircleCheckFill, CircleXmarkFill } from '@gravity-ui/icons';
import { formatDistanceToNow } from 'date-fns';

import { ScheduleRun } from '@/api/server/schedules/getScheduleRuns';

const STATUS_META: Record<
    ScheduleRun['status'],
    { icon: React.ComponentType<{ width?: number; height?: number; fill?: string; className?: string }>; iconClass: string; label: string; textClass: string; spin?: boolean }
> = {
    running: {
        icon: ArrowsRotateRight,
        iconClass: 'text-blue-400',
        label: 'Running',
        textClass: 'text-zinc-200',
        spin: true,
    },
    success: {
        icon: CircleCheckFill,
        iconClass: 'text-green-400',
        label: 'Succeeded',
        textClass: 'text-zinc-200',
    },
    failed: {
        icon: CircleXmarkFill,
        iconClass: 'text-red-400',
        label: 'Failed',
        textClass: 'text-red-300',
    },
};

const ScheduleRunRow = ({ run }: { run: ScheduleRun }) => {
    const meta = STATUS_META[run.status];
    const Icon = meta.icon;
    const stamp = run.startedAt ?? new Date();
    const relative = formatDistanceToNow(stamp, { addSuffix: true });
    const absolute = stamp.toLocaleString();

    return (
        <div className='flex flex-col gap-1 px-4 py-2.5 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors'>
            <div className='flex items-center gap-2.5'>
                <Icon
                    width={14}
                    height={14}
                    fill='currentColor'
                    className={`shrink-0 ${meta.iconClass} ${meta.spin ? 'animate-spin' : ''}`}
                />
                <span className={`text-sm ${meta.textClass}`}>{meta.label}</span>
                <span className='text-zinc-600' aria-hidden>
                    ·
                </span>
                <span className='text-xs text-zinc-500'>{run.trigger === 'manual' ? 'Manual' : 'Cron'}</span>
                <span className='ml-auto text-xs text-zinc-500' title={absolute}>
                    {relative}
                </span>
            </div>
            {run.status === 'failed' && run.errorMessage && (
                <p className='text-xs text-red-300/70 truncate pl-[22px]' title={run.errorMessage}>
                    {run.errorMessage}
                </p>
            )}
        </div>
    );
};

export default ScheduleRunRow;

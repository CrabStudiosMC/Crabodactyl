// Modified by Crabodactyl.
import { ActivityLog } from '@definitions/user';
import { TerminalLine } from '@gravity-ui/icons';
import { formatDistanceToNowStrict } from 'date-fns';
import { Link } from 'react-router-dom';

import UserAvatar from '@/components/elements/UserAvatar';
import ActivityLogMetaButton from '@/components/elements/activity/ActivityLogMetaButton';

import { formatObjectToIdentString } from '@/lib/objects';

import useLocationHash from '@/plugins/useLocationHash';

interface Props {
    activity: ActivityLog;
    children?: React.ReactNode;
}

const ActivityLogEntry = ({ activity }: Props) => {
    const { pathTo } = useLocationHash();
    const actor = activity.relationships.actor;

    // Inline properties (e.g. a file path) shown in the Details column when the
    // entry doesn't carry a full metadata payload behind the details button.
    const inlineProperties =
        !activity.hasAdditionalMetadata && activity.properties && Object.keys(activity.properties).length > 0
            ? formatObjectToIdentString(activity.properties)
            : null;

    return (
        <div className='flex items-center px-5 py-2 border-b border-zinc-800/30 last:border-0 group hover:bg-zinc-800/20 transition-colors duration-150 text-sm'>
            {/* Actor */}
            <div className='w-44 shrink-0 pr-4 flex items-center gap-2.5 min-w-0'>
                <UserAvatar username={actor?.username ?? 'System'} size={24} shape='rounded' className='shrink-0' />
                <span className='font-medium text-zinc-100 truncate'>{actor?.username || 'System'}</span>
            </div>

            {/* Event */}
            <div className='w-56 shrink-0 pr-4 min-w-0'>
                <Link
                    to={`#${pathTo({ event: activity.event })}`}
                    className='inline-block max-w-full truncate font-mono text-xs bg-zinc-800/50 text-zinc-300 px-2 py-1 rounded hover:bg-zinc-700/50 hover:text-brand transition-colors duration-150 align-middle'
                >
                    {activity.event}
                </Link>
            </div>

            {/* Details: inline properties + API tag */}
            <div className='flex-1 min-w-0 pr-4 flex items-center gap-2'>
                {inlineProperties && <span className='truncate text-xs text-zinc-500'>{inlineProperties}</span>}
                {activity.isApi && (
                    <span className='shrink-0 inline-flex items-center gap-1 rounded bg-blue-900/30 px-1.5 py-0.5 text-[10px] font-medium text-blue-300'>
                        <TerminalLine width={11} height={11} fill='currentColor' />
                        API
                    </span>
                )}
            </div>

            {/* IP */}
            <div className='hidden lg:block w-32 shrink-0 pr-4'>
                {activity.ip && <span className='font-mono text-xs text-zinc-400'>{activity.ip}</span>}
            </div>

            {/* When */}
            <div className='w-32 shrink-0 text-right text-xs text-zinc-400'>
                {formatDistanceToNowStrict(activity.timestamp, { addSuffix: true })}
            </div>

            {/* Details button */}
            <div className='w-9 shrink-0 flex justify-end'>
                {activity.hasAdditionalMetadata && <ActivityLogMetaButton meta={activity.properties} />}
            </div>
        </div>
    );
};

export default ActivityLogEntry;

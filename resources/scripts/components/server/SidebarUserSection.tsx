import { ArrowRightFromSquare, ShieldCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { NavLink } from 'react-router-dom';

import UserAvatar from '@/components/elements/UserAvatar';

import http from '@/api/http';

import type { ApplicationStore } from '@/state';

interface SidebarUserSectionProps {
    serverInternalId?: number | string;
    onProfileClick?: () => void;
}

const SidebarUserSection = ({ serverInternalId, onProfileClick }: SidebarUserSectionProps) => {
    const username = useStoreState((state: ApplicationStore) => state.user.data?.username);
    const rootAdmin = useStoreState((state: ApplicationStore) => state.user.data?.rootAdmin);

    const signOut = () => {
        http.post('/auth/logout').finally(() => window.location.assign('/'));
    };

    return (
        <>
            {rootAdmin && (
                <a
                    href={serverInternalId === undefined ? '/admin' : `/admin/servers/view/${serverInternalId}`}
                    aria-label='Admin Panel'
                    title='Admin Panel'
                    className='pyro-sidebar-admin mb-2 flex h-11 items-center gap-3 px-3 text-[15px] font-semibold text-zinc-200 transition-colors hover:text-brand lg:h-10 lg:gap-2 lg:px-4 lg:text-sm lg:text-white lg:hover:text-brand'
                >
                    <ShieldCheck className='size-5 lg:size-[22px]' />
                    <span className='pyro-sidebar-collapse-hide'>Admin Panel</span>
                </a>
            )}
            <div className='pyro-sidebar-user flex items-center gap-3 py-2 pr-1 pl-3'>
                <NavLink
                    to='/account'
                    end
                    onClick={onProfileClick}
                    aria-label='Profile'
                    title='Profile'
                    className='flex min-w-0 flex-1 items-center gap-3 text-zinc-100 transition-colors hover:text-brand aria-[current=page]:text-brand'
                >
                    <UserAvatar username={username} size={40} className='shrink-0 rounded-lg' />
                    <span className='pyro-sidebar-collapse-hide flex min-w-0 flex-1 flex-col'>
                        <span className='truncate text-base font-semibold'>{username ?? 'Account'}</span>
                        <span className='truncate text-[13px] leading-4 text-zinc-400'>
                            {rootAdmin ? 'Administrator' : 'User'}
                        </span>
                    </span>
                </NavLink>
                <button
                    type='button'
                    aria-label='Sign out'
                    title='Sign out'
                    onClick={signOut}
                    className='pyro-sidebar-collapse-hide grid size-10 shrink-0 cursor-pointer place-items-center text-zinc-400 transition-colors hover:text-red-400 focus-visible:text-red-400'
                >
                    <ArrowRightFromSquare width={21} height={21} />
                </button>
            </div>
        </>
    );
};

export default SidebarUserSection;

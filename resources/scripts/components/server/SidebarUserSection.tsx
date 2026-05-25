import { ArrowRightFromSquare, Server, ShieldCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { Link } from 'react-router-dom';

import UserAvatar from '@/components/elements/UserAvatar';

import http from '@/api/http';

import type { ApplicationStore } from '@/state';

interface SidebarUserSectionProps {
    /** When true, the redundant "Server list" row is hidden (used on the
     *  homepage, where you're already on the server list). */
    minimal?: boolean;
    /** When set, the Admin link points to that server's admin page instead of /admin. */
    serverInternalId?: number;
}

// Neutral action row (Admin / Server list). Carries pyro-sidebar-user-option so
// MainSidebar centers it to an icon when the sidebar collapses.
const rowClass =
    'pyro-sidebar-user-option flex items-center gap-2.5 w-full text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden no-underline';

// Sign-out row — same shape, but red-tinted.
const signOutClass =
    'pyro-sidebar-user-option flex items-center gap-2.5 w-full text-left text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 focus:bg-red-500/10 focus:text-red-300 rounded-md px-3 py-1.5 cursor-pointer outline-hidden no-underline';

const SidebarUserSection = ({ minimal = false, serverInternalId }: SidebarUserSectionProps) => {
    const username = useStoreState((state: ApplicationStore) => state.user.data?.username);
    const rootAdmin = useStoreState((state: ApplicationStore) => state.user.data?.rootAdmin);

    const signOut = () => {
        http.post('/auth/logout').finally(() => {
            // @ts-expect-error this is valid
            window.location = '/';
        });
    };

    const adminHref = serverInternalId !== undefined ? `/admin/servers/view/${serverInternalId}` : '/admin';

    return (
        <div className='flex flex-col gap-2'>
            {/* Full-width divider: the footer wrapper is -mx-4 inside the sidebar's
                32px padding, so an extra -mx-4 here reaches the true sidebar edges.
                When collapsed (16px padding) the line overflows but is clipped by the
                sidebar's overflow-x: hidden, so it stays edge-to-edge in both states. */}
            <div aria-hidden className='-mx-4 h-px bg-[#ffffff14]' />

            {/* Profile header — avatar + name + role, links to /account. No hover
                background (per design); when collapsed it centers to just the avatar. */}
            <Link
                to='/account'
                className='pyro-sidebar-user-trigger flex items-center gap-3 w-full px-2.5 py-1 rounded-md outline-hidden no-underline'
                title='Profile'
                aria-label='Profile'
            >
                <UserAvatar username={username} size={32} shape='rounded' className='flex-none' />
                <div className='pyro-sidebar-collapse-hide flex flex-col min-w-0 leading-tight'>
                    <span className='text-base font-semibold text-zinc-100 truncate'>{username ?? 'Account'}</span>
                    <span className='text-xs text-zinc-500 truncate'>{rootAdmin ? 'Administrator' : 'User'}</span>
                </div>
            </Link>

            {/* Action rows — each its own full-width row; Sign out is a red row at the bottom. */}
            <div className='flex flex-col gap-0.5'>
                {rootAdmin && (
                    // Plain <a> so middle-click / cmd-click open in a new tab and so the
                    // admin panel (server-rendered, not part of the SPA) does a full load.
                    <a href={adminHref} className={rowClass} title='Admin' aria-label='Admin'>
                        <ShieldCheck width={16} height={16} fill='currentColor' className='flex-none' />
                        <span className='pyro-sidebar-collapse-hide'>Admin</span>
                    </a>
                )}
                {!minimal && (
                    <Link to='/' className={rowClass} title='Server list' aria-label='Server list'>
                        <Server width={16} height={16} fill='currentColor' className='flex-none' />
                        <span className='pyro-sidebar-collapse-hide'>Server list</span>
                    </Link>
                )}
                <button
                    type='button'
                    onClick={signOut}
                    className={signOutClass}
                    title='Sign out'
                    aria-label='Sign out'
                >
                    <ArrowRightFromSquare width={16} height={16} fill='currentColor' className='flex-none' />
                    <span className='pyro-sidebar-collapse-hide'>Sign out</span>
                </button>
            </div>
        </div>
    );
};

export default SidebarUserSection;

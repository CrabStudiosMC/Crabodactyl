import { ArrowRightFromSquare, Server, ShieldCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { Link } from 'react-router-dom';

import UserAvatar from '@/components/elements/UserAvatar';

import http from '@/api/http';

import type { ApplicationStore } from '@/state';

interface SidebarUserSectionProps {
    /** When true, only the Sign-out option renders. Used on the homepage
     *  where Profile / Server list / Admin would be redundant or available elsewhere. */
    minimal?: boolean;
    /** When set, the Admin link points to that server's admin page instead of /admin. */
    serverInternalId?: number;
}

const sharedItemClass =
    'pyro-sidebar-user-option flex items-center gap-2.5 text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden no-underline';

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

            {/* User row — the avatar+name link to /account; the sign-out button is a
                sibling (NOT nested) so it neither produces invalid nested interactive
                elements nor navigates to /account when clicked. When collapsed, the
                MainSidebar rule centers this row and stacks it as an icon column. */}
            <div className='pyro-sidebar-user-trigger flex items-center gap-3 w-full px-2.5 py-1'>
                <Link
                    to='/account'
                    className='flex-1 min-w-0 flex items-center gap-3 rounded-md outline-hidden no-underline -mx-1 px-1 py-0.5'
                    title='Profile'
                    aria-label='Profile'
                >
                    <UserAvatar username={username} size={32} shape='rounded' className='flex-none' />
                    <span className='pyro-sidebar-collapse-hide flex-1 min-w-0 text-base font-semibold text-zinc-100 truncate'>
                        {username ?? 'Account'}
                    </span>
                </Link>
                <button
                    type='button'
                    className='flex-none flex items-center justify-center rounded-md p-1.5 text-[#ffffff88] hover:text-red-300 focus:text-red-300 cursor-pointer outline-hidden'
                    onClick={signOut}
                    title='Sign out'
                    aria-label='Sign out'
                >
                    <ArrowRightFromSquare width={16} height={16} fill='currentColor' className='flex-none' />
                </button>
            </div>

            {/* Options list — inline, always visible (no dropdown). Profile and Sign out
                now live in the user row above, so only Server list / Admin remain. */}
            {(!minimal || rootAdmin) && (
                <div className='flex flex-col gap-0.5'>
                    {!minimal && (
                        <Link to='/' className={sharedItemClass} title='Server list' aria-label='Server list'>
                            <Server width={14} height={14} fill='currentColor' className='flex-none' />
                            <span className='pyro-sidebar-collapse-hide'>Server list</span>
                        </Link>
                    )}
                    {rootAdmin && (
                        // Plain <a> so middle-click / cmd-click open in a new tab and so the
                        // admin panel (server-rendered, not part of the SPA) navigates with a
                        // full page load.
                        <a href={adminHref} className={sharedItemClass} title='Admin' aria-label='Admin'>
                            <ShieldCheck width={14} height={14} fill='currentColor' className='flex-none' />
                            <span className='pyro-sidebar-collapse-hide'>Admin</span>
                        </a>
                    )}
                </div>
            )}
        </div>
    );
};

export default SidebarUserSection;

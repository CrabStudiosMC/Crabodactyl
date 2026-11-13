import { ArrowRightFromSquare, EllipsisVertical, Person, Server, ShieldCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { Link } from 'react-router-dom';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import UserAvatar from '@/components/elements/UserAvatar';

import http from '@/api/http';

import type { ApplicationStore } from '@/state';

interface SidebarUserSectionProps {
    /** Hide the server-list shortcut when the user is already on the server list. */
    minimal?: boolean;
    /** When set, the Admin link points to that server's admin page instead of /admin. */
    serverInternalId?: number;
    menuContainer?: HTMLElement | null;
}

const menuItemClass =
    'h-8 gap-2 px-2 text-sm font-medium text-zinc-100 cursor-pointer focus:bg-[#ffffff10] hover:bg-[#ffffff10]';

const SidebarUserSection = ({ minimal = false, serverInternalId, menuContainer }: SidebarUserSectionProps) => {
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
        <div className='flex flex-col gap-3'>
            <div aria-hidden className='-mx-4 h-px bg-[#ffffff14]' />

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type='button'
                        className='group pyro-sidebar-user-trigger mx-px flex h-12 w-[calc(100%_-_2px)] items-center gap-2.5 overflow-hidden rounded-lg px-2 text-left outline-hidden transition-colors hover:bg-[#ffffff08]'
                        title='Account menu'
                        aria-label='Open account menu'
                    >
                        <span className='flex-none rounded-[10.67px] p-0.5'>
                            <UserAvatar
                                username={username}
                                size={28}
                                shape='rounded'
                                className='[border-radius:9.33px]'
                            />
                        </span>
                        <span className='pyro-sidebar-collapse-hide flex min-w-0 flex-1 flex-col'>
                            <span className='truncate text-sm leading-[19px] font-semibold text-zinc-100'>
                                {username ?? 'Account'}
                            </span>
                            <span className='truncate text-[11px] leading-[15px] text-zinc-500'>
                                {rootAdmin ? 'Administrator' : 'User'}
                            </span>
                        </span>
                        <EllipsisVertical
                            width={16}
                            height={16}
                            fill='currentColor'
                            className='pyro-sidebar-collapse-hide flex-none text-zinc-500 transition-colors group-hover:text-brand group-data-[state=open]:text-brand'
                        />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    portalContainer={menuContainer}
                    side='top'
                    align='start'
                    sideOffset={8}
                    collisionPadding={12}
                    className='z-99999 w-[266px] max-w-[calc(100vw-24px)] rounded-lg border border-[#ffffff12] bg-none! bg-[#141414]! p-1.5 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] backdrop-blur-none!'
                >
                    <div className='flex flex-col gap-1'>
                        {!minimal && (
                            <DropdownMenuItem asChild className={menuItemClass}>
                                <Link to='/'>
                                    <Server width={16} height={16} fill='currentColor' className='flex-none' />
                                    <span>Server List</span>
                                </Link>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem asChild className={menuItemClass}>
                            <Link to='/account'>
                                <Person width={16} height={16} fill='currentColor' className='flex-none' />
                                <span>Profile</span>
                            </Link>
                        </DropdownMenuItem>
                        {rootAdmin && (
                            <DropdownMenuItem asChild className={menuItemClass}>
                                <a href={adminHref}>
                                    <ShieldCheck width={16} height={16} fill='currentColor' className='flex-none' />
                                    <span>Admin panel</span>
                                </a>
                            </DropdownMenuItem>
                        )}
                    </div>
                    <DropdownMenuSeparator className='mx-0 mt-2.5 mb-1.5' />
                    <DropdownMenuItem
                        onSelect={signOut}
                        className={`${menuItemClass} text-red-400 hover:bg-red-500/10 hover:text-red-300 focus:bg-red-500/10 focus:text-red-300`}
                    >
                        <ArrowRightFromSquare width={16} height={16} fill='currentColor' className='flex-none' />
                        <span>Sign out</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
};

export default SidebarUserSection;

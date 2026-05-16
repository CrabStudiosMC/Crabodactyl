import { ArrowRightFromSquare, ChevronUp, Person, PersonFill, Server, ShieldCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';

import http from '@/api/http';

import type { ApplicationStore } from '@/state';

// Minecraft username regex: 3-16 chars, alphanumeric + underscore. Anything else
// (admins with "first.last", emails as usernames, etc.) falls back to the
// PersonFill placeholder rather than a misleading Steve head.
const MC_USERNAME = /^[A-Za-z0-9_]{3,16}$/;

interface SidebarUserDropdownProps {
    /** When true, the dropdown only renders a Sign-out option. Used on the homepage
     *  where Profile / Server list / Admin would be redundant or available elsewhere. */
    minimal?: boolean;
    /** When set, the Admin link points to that server's admin page instead of /admin. */
    serverInternalId?: number;
}

const sharedItemClass =
    'flex items-center gap-2.5 text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden no-underline';

const SidebarUserDropdown = ({ minimal = false, serverInternalId }: SidebarUserDropdownProps) => {
    const [open, setOpen] = useState(false);
    const [avatarFailed, setAvatarFailed] = useState(false);

    const username = useStoreState((state: ApplicationStore) => state.user.data?.username);
    const rootAdmin = useStoreState((state: ApplicationStore) => state.user.data?.rootAdmin);

    // 64px source for the 32px slot — sharp on 2x/retina displays without
    // pulling down a larger image than we'll actually render.
    const avatarUrl =
        username && MC_USERNAME.test(username)
            ? `https://api.mcheads.org/head/${encodeURIComponent(username)}/64`
            : null;

    const signOut = () => {
        http.post('/auth/logout').finally(() => {
            // @ts-expect-error this is valid
            window.location = '/';
        });
    };

    const adminHref = serverInternalId !== undefined ? `/admin/servers/view/${serverInternalId}` : '/admin';

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <button
                    type='button'
                    className='pyro-sidebar-user-trigger flex items-center gap-3 w-full px-2.5 py-2 rounded-md hover:bg-[#ffffff13] transition-colors cursor-pointer text-left justify-start'
                >
                    <span className='flex-none w-8 h-8 rounded-md bg-[#ffffff11] flex items-center justify-center text-zinc-300 overflow-hidden'>
                        {avatarUrl && !avatarFailed ? (
                            <img
                                src={avatarUrl}
                                alt={username ?? 'avatar'}
                                width={32}
                                height={32}
                                onError={() => setAvatarFailed(true)}
                                className='w-full h-full object-cover'
                            />
                        ) : (
                            <PersonFill width={18} height={18} fill='currentColor' />
                        )}
                    </span>
                    <span className='pyro-sidebar-collapse-hide flex-1 min-w-0 text-base font-semibold text-zinc-100 truncate'>
                        {username ?? 'Account'}
                    </span>
                    <ChevronUp
                        width={14}
                        height={14}
                        className={`pyro-sidebar-collapse-hide text-zinc-400 flex-none transition-transform ${open ? 'rotate-180' : ''}`}
                        fill='currentColor'
                    />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className='[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                sideOffset={6}
                side='top'
                align='start'
            >
                {!minimal && (
                    <>
                        <DropdownMenuItem asChild className={sharedItemClass}>
                            <Link to='/account'>
                                <Person width={14} height={14} fill='currentColor' />
                                Profile
                            </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className={sharedItemClass}>
                            <Link to='/'>
                                <Server width={14} height={14} fill='currentColor' />
                                Server list
                            </Link>
                        </DropdownMenuItem>
                    </>
                )}
                {rootAdmin && (
                    <DropdownMenuItem asChild className={sharedItemClass}>
                        {/* Plain <a> so middle-click / cmd-click open in a new tab and
                            so the admin panel (which is server-rendered, not part of the
                            SPA) actually navigates with a full page load. */}
                        <a href={adminHref}>
                            <ShieldCheck width={14} height={14} fill='currentColor' />
                            Admin
                        </a>
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem
                    className='flex items-center gap-2.5 text-sm text-red-300 hover:text-red-200 hover:bg-red-500/15 focus:bg-red-500/15 focus:text-red-200 rounded-md px-3 py-1.5 cursor-pointer outline-hidden'
                    onSelect={signOut}
                >
                    <ArrowRightFromSquare width={14} height={14} fill='currentColor' />
                    Sign out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

export default SidebarUserDropdown;

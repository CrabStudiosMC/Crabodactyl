import { Check, ChevronDown } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { forwardRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import useSWR from 'swr';

import type { ServerRouteDefinition } from '@/routers/routeTypes';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import Spinner from '@/components/elements/Spinner';

import getServers from '@/api/getServers';

import { ServerContext } from '@/state/server';

const sharedItemClass = 'cursor-pointer font-medium text-zinc-300 focus:text-zinc-100 no-underline';

interface CurrentServerSwitcherProps {
    serverId: string;
    /** The Home route's icon, rendered as the leading icon (matches the old Home tab). */
    icon?: ServerRouteDefinition['icon'];
}

/**
 * The first item in the server sidebar: the server name itself. The name is a
 * NavLink to Home/Console, while the sibling chevron opens the server switcher
 * without navigating.
 *
 * The forwarded ref is attached to the Home NavLink so ServerRouter's highlight
 * math (`ref.current.offsetTop`) tracks this item exactly like the others. The
 * NavLink is the full 36px slot (padding 8px 0) so its offsetTop matches a
 * regular `& > a` item.
 */
const CurrentServerSwitcher = forwardRef<HTMLAnchorElement, CurrentServerSwitcherProps>(
    ({ serverId, icon: Icon }, ref) => {
        const [open, setOpen] = useState(false);

        const currentId = ServerContext.useStoreState((state) => state.server.data?.id);
        const currentName = ServerContext.useStoreState((state) => state.server.data?.name);
        const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);

        // Only fetch the list while the dropdown is open.
        const { data, isLoading } = useSWR(
            open ? ['server-switcher', 'summary', rootAdmin, 100] : null,
            () => getServers({ view: 'summary', perPage: 100, type: rootAdmin ? 'admin-all' : undefined }),
            { revalidateOnFocus: false },
        );

        const servers = data?.items ?? [];
        const switchLabel = currentName ? `Switch server (current: ${currentName})` : 'Switch server';

        return (
            <DropdownMenu open={open} onOpenChange={setOpen}>
                {/* Row container. No vertical padding here — the slot metrics live on
                the NavLink itself (below) so its offsetTop matches a regular
                `& > a` nav item exactly and the sidebar highlight lines up. */}
                <div className='flex items-stretch'>
                    {/* The Home/Console link — carries the ref + the active highlight.
                    It IS the 36px slot (padding 8px 0, min-height 36), mirroring
                    the `& > a` rule in MainSidebar so offsetTop lines up with the
                    other tabs and the highlight centers correctly. */}
                    <NavLink
                        ref={ref}
                        to={`/server/${serverId}`}
                        end
                        // MainSidebar's `& > a.active` brand rule doesn't reach this
                        // NavLink (it isn't a direct <ul> child), so colour the active
                        // state ourselves to match the other tabs.
                        className={({ isActive }) =>
                            `flex flex-row items-center gap-2 flex-1 min-w-0 py-2 min-h-[36px] font-semibold transition-colors duration-200 hover:text-brand ${
                                isActive ? 'text-brand' : 'text-zinc-300'
                            }`
                        }
                    >
                        {/* Home icon — rendered identically to ServerSidebarNavItem
                        (22x22, flex-none, no wrapper/padding, gap-2 to the label) so it
                        sits in the EXACT same position as the original Home tab icon. */}
                        {Icon && (
                            <Icon
                                width={22}
                                height={22}
                                fill='currentColor'
                                className='pyro-sidebar-collapse-hide flex-none'
                            />
                        )}
                        <span className='pyro-sidebar-collapse-hide flex-1 min-w-0 text-sm font-semibold truncate'>
                            {currentName ?? 'Server'}
                        </span>
                        {/* Collapsed: Home icon only, centered, still links to Home. */}
                        <span className='pyro-sidebar-collapse-show w-full flex items-center justify-center'>
                            {Icon && <Icon width={22} height={22} fill='currentColor' />}
                        </span>
                    </NavLink>
                    {/* Sibling chevron — opens the switcher, never navigates. Kept in
                    normal flow as a flex sibling: horizontal layout doesn't affect
                    the NavLink's offsetTop (which the highlight measures), only its
                    width. Hidden when collapsed (switcher is expanded-only); the
                    NavLink then spans full width and centers the dot. */}
                    <DropdownMenuTrigger asChild>
                        <button
                            type='button'
                            aria-label={switchLabel}
                            className='pyro-sidebar-collapse-hide flex-none self-center flex items-center justify-center w-6 h-6 cursor-pointer text-zinc-300 opacity-50 hover:opacity-100 hover:text-brand transition'
                        >
                            <ChevronDown
                                width={14}
                                height={14}
                                className={`transition-transform ${open ? 'rotate-180' : ''}`}
                                fill='currentColor'
                            />
                        </button>
                    </DropdownMenuTrigger>
                </div>
                <DropdownMenuContent
                    className='z-99999 w-64 max-w-[calc(100vw-24px)] bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] ring-1 ring-inset ring-[#ffffff06] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)]'
                    sideOffset={8}
                    collisionPadding={12}
                    side='bottom'
                    align='end'
                >
                    <div className='px-2 py-1.5 text-xs font-medium text-zinc-500'>Switch server</div>

                    {isLoading ? (
                        <div className='flex items-center justify-center py-5'>
                            <Spinner size='small' />
                        </div>
                    ) : servers.length === 0 ? (
                        <div className='px-2 py-3 text-sm text-zinc-500'>No servers available</div>
                    ) : (
                        <div className='max-h-[280px] overflow-y-auto'>
                            {servers.map((server) => {
                                const isCurrent = server.id === currentId;

                                return (
                                    <DropdownMenuItem key={server.uuid} asChild className={sharedItemClass}>
                                        <Link to={`/server/${server.id}`} aria-current={isCurrent ? 'page' : undefined}>
                                            <span className='flex-1 min-w-0 truncate'>{server.name}</span>
                                            {isCurrent && (
                                                <Check
                                                    width={14}
                                                    height={14}
                                                    fill='currentColor'
                                                    className='ml-3 flex-none text-brand'
                                                />
                                            )}
                                        </Link>
                                    </DropdownMenuItem>
                                );
                            })}
                        </div>
                    )}

                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className={`${sharedItemClass} text-zinc-400`}>
                        <Link to='/'>View all servers</Link>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        );
    },
);

CurrentServerSwitcher.displayName = 'CurrentServerSwitcher';

export default CurrentServerSwitcher;

import { Check, ChevronDown, Magnifier } from '@gravity-ui/icons';
import debounce from 'debounce';
import { forwardRef, useMemo, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import useSWR from 'swr';

import Spinner from '@/components/elements/Spinner';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';

import getServers from '@/api/getServers';
import type { Server } from '@/api/server/getServer';
import type { ServerRouteDefinition } from '@/routers/routes';

import { ServerContext } from '@/state/server';
import type { ServerStatus as LiveServerStatus } from '@/state/server';

// --- Status dot styling --------------------------------------------------

// The current server uses the LIVE power state (s.status.value). Color by
// running → green, starting/stopping → amber, offline/null → zinc.
const liveDotClass = (status: LiveServerStatus): string => {
    switch (status) {
        case 'running':
            return 'bg-green-400 shadow-[0_0_8px_rgba(67,199,96,0.7)]';
        case 'starting':
        case 'stopping':
            return 'bg-amber-400 shadow-[0_0_8px_rgba(234,179,8,0.7)]';
        default:
            return 'bg-zinc-500';
    }
};

const liveStatusLabel = (status: LiveServerStatus): string => {
    switch (status) {
        case 'running':
            return 'Running';
        case 'starting':
            return 'Starting';
        case 'stopping':
            return 'Stopping';
        case 'offline':
            return 'Offline';
        default:
            return 'Unknown';
    }
};

// For OTHER servers in the list we intentionally do NOT issue N live-stat
// websocket/HTTP requests. We only tint from the install/suspend status that
// already ships with the paginated payload (server.data.status), defaulting
// to a neutral dot otherwise.
const listDotClass = (status: Server['status']): string => {
    switch (status) {
        case 'suspended':
        case 'install_failed':
        case 'reinstall_failed':
            return 'bg-red-400/80';
        case 'installing':
        case 'restoring_backup':
            return 'bg-blue-400/80';
        default:
            return 'bg-zinc-500/70';
    }
};

const StatusDot = ({
    className,
    title,
    pulse,
    size = 'w-2.5 h-2.5',
}: {
    className: string;
    title?: string;
    pulse?: boolean;
    size?: string;
}) => (
    <span
        title={title}
        aria-hidden
        className={`shrink-0 ${size} rounded-full ${className} ${pulse ? 'animate-pulse' : ''}`}
    />
);

const sharedItemClass =
    'flex items-center gap-2.5 text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden no-underline';

interface CurrentServerSwitcherProps {
    serverId: string;
    /** The Home route's icon, rendered as the leading icon (matches the old Home tab). */
    icon?: ServerRouteDefinition['icon'];
}

/**
 * The first item in the server sidebar: the server name itself. The name (with
 * a live status dot) is a NavLink to Home/Console — so it gets the orange
 * active-highlight like the other nav tabs. A sibling chevron button opens the
 * server-switcher dropdown without navigating.
 *
 * The forwarded ref is attached to the Home NavLink so ServerRouter's highlight
 * math (`ref.current.offsetTop`) tracks this item exactly like the others. The
 * NavLink is the full 36px slot (padding 8px 0) so its offsetTop matches a
 * regular `& > a` item; the chevron is absolutely positioned and does not
 * affect that measurement.
 */
const CurrentServerSwitcher = forwardRef<HTMLAnchorElement, CurrentServerSwitcherProps>(({ serverId, icon: Icon }, ref) => {
    const [open, setOpen] = useState(false);
    const [searchInput, setSearchInput] = useState('');
    const [query, setQuery] = useState('');

    const navigate = useNavigate();

    const currentId = ServerContext.useStoreState((state) => state.server.data?.id);
    const currentName = ServerContext.useStoreState((state) => state.server.data?.name);
    const liveStatus = ServerContext.useStoreState((state) => state.status.value);

    // Debounce the typed value into the SWR key so we don't fire a request per
    // keystroke. Recreated only once (empty dep list) — the setter is stable.
    const debouncedSetQuery = useMemo(
        () =>
            debounce((value: string) => {
                setQuery(value);
            }, 300),
        [],
    );

    const onSearchChange = (value: string) => {
        setSearchInput(value);
        debouncedSetQuery(value.trim());
    };

    // Only fetch the list while the dropdown is open.
    const { data, isLoading } = useSWR(
        open ? ['server-switcher', query] : null,
        () => getServers({ type: 'owner', query: query || undefined }),
        { revalidateOnFocus: false },
    );

    const servers = data?.items ?? [];

    const switchLabel = currentName
        ? `Switch server (current: ${currentName} — ${liveStatusLabel(liveStatus)})`
        : 'Switch server';

    return (
        <DropdownMenu
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) {
                    // Reset search state when closing so it re-opens clean.
                    setSearchInput('');
                    setQuery('');
                }
            }}
        >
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
                className='[width:var(--radix-dropdown-menu-trigger-width)] min-w-[240px] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                sideOffset={6}
                side='bottom'
                align='start'
            >
                {/* Search input */}
                <div className='flex items-center gap-2 px-2.5 py-1.5 mb-1 rounded-md bg-[#ffffff0a] border border-[#ffffff10]'>
                    <Magnifier width={14} height={14} className='text-zinc-500 flex-none' fill='currentColor' />
                    <input
                        autoFocus
                        type='text'
                        value={searchInput}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder='Search servers...'
                        // Let typing inside the input work without Radix's typeahead
                        // hijacking keystrokes to move focus between menu items.
                        onKeyDown={(e) => e.stopPropagation()}
                        className='flex-1 min-w-0 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-hidden border-none p-0'
                    />
                </div>

                {isLoading ? (
                    <div className='flex items-center justify-center py-4'>
                        <Spinner size='small' />
                    </div>
                ) : servers.length === 0 ? (
                    <div className='px-3 py-3 text-sm text-zinc-500 text-center'>No servers found</div>
                ) : (
                    <div className='max-h-[280px] overflow-y-auto'>
                        {servers.map((server) => {
                            const isCurrent = server.id === currentId;
                            const content = (
                                <>
                                    <StatusDot
                                        className={
                                            isCurrent ? liveDotClass(liveStatus) : listDotClass(server.status)
                                        }
                                    />
                                    <span className='flex-1 min-w-0 truncate'>{server.name}</span>
                                    {isCurrent && (
                                        <Check
                                            width={14}
                                            height={14}
                                            className='text-zinc-300 flex-none'
                                            fill='currentColor'
                                        />
                                    )}
                                </>
                            );

                            if (isCurrent) {
                                // Already here — render a non-navigating, highlighted row.
                                return (
                                    <DropdownMenuItem
                                        key={server.uuid}
                                        className={`${sharedItemClass} bg-[#ffffff0d] text-[#ffffff]`}
                                        // Keep the menu open; selecting the current server is a no-op.
                                        onSelect={(e) => e.preventDefault()}
                                    >
                                        {content}
                                    </DropdownMenuItem>
                                );
                            }

                            return (
                                <DropdownMenuItem
                                    key={server.uuid}
                                    asChild
                                    className={sharedItemClass}
                                    onSelect={() => navigate(`/server/${server.id}`)}
                                >
                                    <Link to={`/server/${server.id}`}>{content}</Link>
                                </DropdownMenuItem>
                            );
                        })}
                    </div>
                )}

                <DropdownMenuSeparator />
                {/* Preserves the back-to-dashboard affordance the logo used to provide. */}
                <DropdownMenuItem asChild className={sharedItemClass}>
                    <Link to='/'>View all servers &rarr;</Link>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
});

CurrentServerSwitcher.displayName = 'CurrentServerSwitcher';

export default CurrentServerSwitcher;

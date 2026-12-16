// Modified by Crabodactyl.
import { Gear, House, Key, Lock, Xmark } from '@gravity-ui/icons';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import React, { Fragment, useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';

import type { FeatureLimitKey, ServerRouteDefinition } from '@/routers/routeTypes';

import Can from '@/components/elements/Can';
import Logo from '@/components/elements/PyroLogo';
import SidebarUserSection from '@/components/server/SidebarUserSection';
import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

import { ServerContext } from '@/state/server';

interface MobileFullScreenMenuProps {
    isVisible: boolean;
    onClose: () => void;
    serverInternalId?: number | string;
    children: React.ReactNode;
}

const MobileFullScreenMenu = ({ isVisible, onClose, serverInternalId, children }: MobileFullScreenMenuProps) => {
    const closeButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!isVisible) return;

        const desktopViewport = window.matchMedia('(min-width: 64rem)');
        const closeOnDesktop = () => {
            if (desktopViewport.matches) onClose();
        };

        closeOnDesktop();
        desktopViewport.addEventListener('change', closeOnDesktop);
        return () => desktopViewport.removeEventListener('change', closeOnDesktop);
    }, [isVisible, onClose]);

    return (
        <Dialog
            open={isVisible}
            onClose={onClose}
            initialFocus={closeButtonRef}
            className='pyro-mobile-nav relative z-9999 lg:hidden'
        >
            <DialogBackdrop
                transition
                className='fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-200 data-closed:opacity-0 motion-reduce:transition-none'
            />
            <DialogPanel
                transition
                className='fixed inset-y-0 right-0 flex w-[calc(100%-2.5rem)] max-w-[360px] flex-col bg-[#0b0b0c] shadow-2xl transition-transform duration-200 ease-out data-closed:translate-x-full motion-reduce:transition-none'
            >
                <DialogTitle className='sr-only'>Navigation menu</DialogTitle>
                <div className='flex h-16 shrink-0 items-center justify-between pl-5 pr-3'>
                    <NavLink to='/' onClick={onClose} className='h-12' aria-label='Crabodactyl home'>
                        <Logo />
                    </NavLink>
                    <button
                        ref={closeButtonRef}
                        type='button'
                        onClick={onClose}
                        className='grid size-11 place-items-center text-zinc-300 active:text-brand'
                        aria-label='Close menu'
                    >
                        <Xmark width={22} height={22} />
                    </button>
                </div>
                <nav className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-1'>{children}</nav>
                <div className='shrink-0 px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]'>
                    <SidebarUserSection serverInternalId={serverInternalId} onProfileClick={onClose} />
                </div>
            </DialogPanel>
        </Dialog>
    );
};

interface NavigationItemProps {
    to: string;
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    children: React.ReactNode;
    end?: boolean;
    onClick: () => void;
}

const NavigationItem = ({ to, icon: Icon, children, end = false, onClick }: NavigationItemProps) => (
    <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
            `relative flex h-11 items-center gap-3 px-3 rounded-lg transition-colors duration-150 ${
                isActive ? 'bg-brand/10 text-brand' : 'text-zinc-200 active:bg-white/5'
            }`
        }
        onClick={onClick}
    >
        {({ isActive }) => (
            <>
                {isActive && (
                    <span aria-hidden className='absolute left-0 top-3 bottom-3 w-[3px] rounded-full bg-brand' />
                )}
                <Icon width={20} height={20} fill='currentColor' className='flex-none' />
                <span className='truncate text-[15px] font-semibold'>{children}</span>
            </>
        )}
    </NavLink>
);

const CategoryHeading = ({ children }: { children: React.ReactNode }) => (
    <p className='px-3 mt-3 mb-1 text-[11px] leading-4 font-semibold uppercase tracking-wider text-zinc-400'>
        {children}
    </p>
);

interface DashboardMobileMenuProps {
    isVisible: boolean;
    onClose: () => void;
}

export const DashboardMobileMenu = ({ isVisible, onClose }: DashboardMobileMenuProps) => {
    return (
        <MobileFullScreenMenu isVisible={isVisible} onClose={onClose}>
            <NavigationItem to='/' icon={House} end onClick={onClose}>
                Servers
            </NavigationItem>
            <NavigationItem to='/account/api' icon={Lock} end onClick={onClose}>
                API Keys
            </NavigationItem>
            <NavigationItem to='/account/ssh' icon={Key} end onClick={onClose}>
                SSH Keys
            </NavigationItem>
            <NavigationItem to='/account' icon={Gear} end onClick={onClose}>
                Account Settings
            </NavigationItem>
        </MobileFullScreenMenu>
    );
};

interface ServerMobileNavItemProps {
    route: ServerRouteDefinition;
    serverId: string;
    onClose: () => void;
}

const ServerMobileNavItem = ({ route, serverId, onClose }: ServerMobileNavItemProps) => {
    const { icon: Icon, name, path, permission, featureLimit, requiresMinecraft, end } = route;

    const serverName = ServerContext.useStoreState((state) => state.server.data?.name);
    const featureLimits = ServerContext.useStoreState((state) => state.server.data?.featureLimits);
    const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || []);

    const isVisible = (): boolean => {
        if (requiresMinecraft) {
            const hasMinecraftLoader = getAvailableLoaders(eggFeatures).length > 0;
            if (!hasMinecraftLoader) return false;
        }
        if (!featureLimit) return true;
        // Map the Network route's 'network' key onto the underlying 'allocations' limit.
        const key = (featureLimit === 'network' ? 'allocations' : featureLimit) as FeatureLimitKey;
        // null = unlimited; treat as visible. ?? 0 below would otherwise hide it.
        if (featureLimits?.[key] === null) return true;
        const limitValue = featureLimits?.[key] ?? 0;
        return limitValue !== 0;
    };

    if (!isVisible() || !Icon || !name) return null;

    const to = path ? `/server/${serverId}/${path}` : `/server/${serverId}`;

    const NavContent = (
        <NavigationItem to={to} icon={Icon} end={end} onClick={onClose}>
            {path ? name : serverName || name}
        </NavigationItem>
    );

    if (permission === null || permission === undefined) {
        return NavContent;
    }

    return (
        <Can action={permission} matchAny>
            {NavContent}
        </Can>
    );
};

interface ServerMobileMenuProps {
    isVisible: boolean;
    onClose: () => void;
    serverId?: string;
    serverInternalId?: number | string;
    routes: ServerRouteDefinition[];
    databaseLimit?: number | null;
    backupLimit?: number | null;
    allocationLimit?: number | null;
}

export const ServerMobileMenu = ({ isVisible, onClose, serverId, serverInternalId, routes }: ServerMobileMenuProps) => {
    if (!serverId) return null;

    // Group routes by category — mirrors the desktop sidebar grouping.
    const CATEGORY_ORDER: (string | undefined)[] = [undefined, 'Files & Data', 'Configuration', 'Management'];
    const buckets = new Map<string | undefined, ServerRouteDefinition[]>();
    for (const r of routes) {
        const cat = r.category;
        if (!buckets.has(cat)) buckets.set(cat, []);
        buckets.get(cat)!.push(r);
    }
    for (const r of routes) {
        if (!CATEGORY_ORDER.includes(r.category)) CATEGORY_ORDER.push(r.category);
    }
    const groups = CATEGORY_ORDER.filter((c) => buckets.has(c)).map((c) => ({ category: c, routes: buckets.get(c)! }));

    return (
        <MobileFullScreenMenu isVisible={isVisible} onClose={onClose} serverInternalId={serverInternalId}>
            {groups.map((group) => (
                <Fragment key={group.category ?? '__home'}>
                    {group.category && <CategoryHeading>{group.category}</CategoryHeading>}
                    {group.routes.map((route) => (
                        <ServerMobileNavItem
                            key={route.path || 'home'}
                            route={route}
                            serverId={serverId}
                            onClose={onClose}
                        />
                    ))}
                </Fragment>
            ))}
        </MobileFullScreenMenu>
    );
};

export default MobileFullScreenMenu;

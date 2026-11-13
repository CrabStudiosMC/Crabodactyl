// Modified by Crabodactyl.
import { AbbrApi, FileText, Gear, House, Key, Xmark } from '@gravity-ui/icons';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import React, { Fragment, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';

import type { FeatureLimitKey, ServerRouteDefinition } from '@/routers/routeTypes';

import Can from '@/components/elements/Can';
import SidebarUserSection from '@/components/server/SidebarUserSection';
import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

import { ServerContext } from '@/state/server';

interface MobileFullScreenMenuProps {
    isVisible: boolean;
    onClose: () => void;
    /** When true, the user dropdown at the bottom only shows Sign out (homepage uses this). */
    minimalUser?: boolean;
    children: React.ReactNode;
}

const MobileFullScreenMenu = ({ isVisible, onClose, minimalUser, children }: MobileFullScreenMenuProps) => {
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const [menuContainer, setMenuContainer] = useState<HTMLElement | null>(null);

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
        <Dialog open={isVisible} onClose={onClose} initialFocus={closeButtonRef} className='relative z-9999 lg:hidden'>
            <DialogPanel
                ref={setMenuContainer}
                className='pyro-mobile-menu-anim fixed inset-0 bg-[#0a0a0a]/98 backdrop-blur-md pt-16 flex flex-col'
            >
                <DialogTitle className='sr-only'>Navigation menu</DialogTitle>
                <button
                    ref={closeButtonRef}
                    type='button'
                    onClick={onClose}
                    className='absolute top-4 right-4 p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-md transition-colors'
                    aria-label='Close menu'
                >
                    <Xmark width={22} height={22} fill='currentColor' />
                </button>

                <div className='flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-4'>
                    <nav className='space-y-1'>{children}</nav>
                </div>

                <div className='shrink-0 px-3 pt-2 pb-5 border-t border-[#ffffff0d] bg-[#080808]/80'>
                    <SidebarUserSection minimal={minimalUser} menuContainer={menuContainer} />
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
            `relative flex items-center gap-3 px-4 py-3 rounded-md transition-colors duration-150 ${
                isActive
                    ? 'bg-[#ffffff08] text-brand'
                    : 'text-zinc-200 hover:text-white hover:bg-[#ffffff08] active:bg-[#ffffff12]'
            }`
        }
        onClick={onClick}
    >
        {({ isActive }) => (
            <>
                {isActive && (
                    <span aria-hidden className='absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-brand' />
                )}
                <Icon width={20} height={20} fill='currentColor' className='flex-none' />
                <span className='text-base font-semibold'>{children}</span>
            </>
        )}
    </NavLink>
);

const CategoryHeading = ({ children }: { children: React.ReactNode }) => (
    <p className='px-4 mt-5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>{children}</p>
);

interface DashboardMobileMenuProps {
    isVisible: boolean;
    onClose: () => void;
}

export const DashboardMobileMenu = ({ isVisible, onClose }: DashboardMobileMenuProps) => {
    return (
        <MobileFullScreenMenu isVisible={isVisible} onClose={onClose} minimalUser>
            <NavigationItem to='/' icon={House} end onClick={onClose}>
                Servers
            </NavigationItem>
            <NavigationItem to='/account/api' icon={AbbrApi} end onClick={onClose}>
                API Keys
            </NavigationItem>
            <NavigationItem to='/account/ssh' icon={Key} end onClick={onClose}>
                SSH Keys
            </NavigationItem>
            <NavigationItem to='/account/activity' icon={FileText} end onClick={onClose}>
                Activity
            </NavigationItem>
            <NavigationItem to='/account' icon={Gear} end onClick={onClose}>
                Settings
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
            {name}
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
    routes: ServerRouteDefinition[];
    databaseLimit?: number | null;
    backupLimit?: number | null;
    allocationLimit?: number | null;
}

export const ServerMobileMenu = ({ isVisible, onClose, serverId, routes }: ServerMobileMenuProps) => {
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
        <MobileFullScreenMenu isVisible={isVisible} onClose={onClose}>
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

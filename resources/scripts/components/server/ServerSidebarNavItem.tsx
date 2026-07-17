// Modified by Crabodactyl.
import { forwardRef } from 'react';
import { NavLink } from 'react-router-dom';

import type { FeatureLimitKey, ServerRouteDefinition } from '@/routers/routeTypes';

import Can from '@/components/elements/Can';
import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

import { ServerContext } from '@/state/server';

interface ServerSidebarNavItemProps {
    route: ServerRouteDefinition;
    serverId: string;
    onClick?: () => void;
}

/**
 * A dynamic sidebar navigation item that handles:
 * - Permission checking via Can component
 * - Feature limit visibility (databases, backups, allocations)
 */
const ServerSidebarNavItem = forwardRef<HTMLAnchorElement, ServerSidebarNavItemProps>(
    ({ route, serverId, onClick }, ref) => {
        const { icon: Icon, name, path, permission, featureLimit, requiresMinecraft, end } = route;

        const featureLimits = ServerContext.useStoreState((state) => state.server.data?.featureLimits);
        const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || []);

        const isVisible = (): boolean => {
            if (requiresMinecraft) {
                const hasMinecraftLoader = getAvailableLoaders(eggFeatures).length > 0;
                if (!hasMinecraftLoader) return false;
            }
            if (!featureLimit) return true;
            // The Network route advertises featureLimit:'network', but the server
            // state exposes the underlying limit under `allocations`.
            const key = (featureLimit === 'network' ? 'allocations' : featureLimit) as FeatureLimitKey;
            if (featureLimits?.[key] === null) return true;
            const limitValue = featureLimits?.[key] ?? 0;
            return limitValue !== 0;
        };

        if (!isVisible()) return null;

        const to = path ? `/server/${serverId}/${path}` : `/server/${serverId}`;

        const NavContent = (
            <NavLink
                ref={ref}
                to={to}
                end={end}
                onClick={onClick}
                className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
            >
                {Icon && <Icon width={22} height={22} fill='currentColor' />}
                <p className='pyro-sidebar-collapse-hide'>{name}</p>
            </NavLink>
        );

        if (permission === null || permission === undefined) {
            return NavContent;
        }

        return (
            <Can action={permission} matchAny>
                {NavContent}
            </Can>
        );
    },
);

ServerSidebarNavItem.displayName = 'ServerSidebarNavItem';

export default ServerSidebarNavItem;

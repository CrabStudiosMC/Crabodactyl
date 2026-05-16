// Modified by Crabodactyl.
import { forwardRef, useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';

import type { FeatureLimitKey, ServerRouteDefinition } from '@/routers/routes';

import Can from '@/components/elements/Can';

import { getSubdomainInfo } from '@/api/server/network/subdomain';

import { ServerContext } from '@/state/server';

import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

interface ServerSidebarNavItemProps {
    route: ServerRouteDefinition;
    serverId: string;
    onClick?: () => void;
}

/**
 * A dynamic sidebar navigation item that handles:
 * - Permission checking via Can component
 * - Feature limit visibility (databases, backups, allocations)
 * - Network feature with subdomain support check
 */
const ServerSidebarNavItem = forwardRef<HTMLAnchorElement, ServerSidebarNavItemProps>(
    ({ route, serverId, onClick }, ref) => {
        const { icon: Icon, name, path, permission, featureLimit, requiresMinecraft, end } = route;

        // Feature limits from server state
        const featureLimits = ServerContext.useStoreState((state) => state.server.data?.featureLimits);
        const uuid = ServerContext.useStoreState((state) => state.server.data?.uuid);
        const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || []);

        // State for subdomain support check (only for network route)
        const [subdomainSupported, setSubdomainSupported] = useState(false);

        // Check subdomain support for network feature
        useEffect(() => {
            if (featureLimit !== 'network' || !uuid) return;

            const checkSubdomainSupport = async () => {
                try {
                    const data = await getSubdomainInfo(uuid);
                    setSubdomainSupported(data.supported);
                } catch {
                    setSubdomainSupported(false);
                }
            };

            checkSubdomainSupport();
        }, [featureLimit, uuid]);

        // Check if the item should be visible based on feature limits
        const isVisible = (): boolean => {
            if (requiresMinecraft) {
                // Detect a Minecraft loader via the egg's feature flags
                // (mod/forge, plugin/paper, etc). If none are present, the
                // egg isn't Minecraft and the nav item stays hidden.
                const hasMinecraftLoader = getAvailableLoaders(eggFeatures).length > 0;
                if (!hasMinecraftLoader) return false;
            }
            if (!featureLimit) return true;
            if (featureLimits?.[featureLimit] === null) return true;
            if (featureLimit === 'network') {
                // Network is visible if allocations > 0 OR subdomain is supported
                if (featureLimits?.allocations === null) return true;

                const allocationLimit = featureLimits?.allocations ?? 0;
                return allocationLimit > 0 || subdomainSupported;
            }

            // For other feature limits (databases, backups, allocations)
            const limitValue = featureLimits?.[featureLimit as FeatureLimitKey] ?? 0;
            return limitValue !== 0;
        };

        // Don't render if feature limit hides this item
        if (!isVisible()) return null;

        // Build the navigation link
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

        // If permission is null or undefined, render without permission check
        if (permission === null || permission === undefined) {
            return NavContent;
        }

        // Wrap with permission check
        return (
            <Can action={permission} matchAny>
                {NavContent}
            </Can>
        );
    },
);

ServerSidebarNavItem.displayName = 'ServerSidebarNavItem';

export default ServerSidebarNavItem;

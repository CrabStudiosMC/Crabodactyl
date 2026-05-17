// Modified by Crabodactyl.
import { useMemo } from 'react';

import { ServerContext } from '@/state/server';

import { useDeepCompareMemo } from '@/plugins/useDeepCompareMemo';

export const usePermissions = (action: string | string[]): boolean[] => {
    const userPermissions = ServerContext.useStoreState((state) => state.server.permissions);

    // Build a Set once per permissions change so individual lookups below are O(1)
    // instead of repeated O(n) Array.indexOf scans (this hook is called on most
    // permission-gated UI).
    const permissionSet = useMemo(() => new Set(userPermissions), [userPermissions]);

    return useDeepCompareMemo(() => {
        if (userPermissions[0] === '*') {
            return Array(Array.isArray(action) ? action.length : 1).fill(true);
        }

        return (Array.isArray(action) ? action : [action]).map((permission) => {
            // Allows checking for any permission matching a name, for example files.*
            // will return if the user has any permission under the file.XYZ namespace.
            if (permission.endsWith('.*')) {
                const prefix = permission.split('.')?.[0] ?? '';
                for (const p of permissionSet) {
                    if (p.startsWith(prefix)) return true;
                }
                return false;
            }
            return permissionSet.has(permission);
        });
    }, [action, userPermissions]);
};

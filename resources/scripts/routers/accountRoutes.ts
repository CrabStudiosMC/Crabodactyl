// Modified by Crabodactyl.
import { lazy } from 'react';

import type { RouteDefinition } from '@/routers/routeTypes';

// Account screens are not needed for the server list. Keeping every screen
// behind a lazy boundary prevents forms, validation, QR, and activity tooling
// from joining the dashboard's initial chunk.
const AccountOverviewContainer = lazy(() => import('@/components/dashboard/AccountOverviewContainer'));
const SignedInDevices = lazy(() => import('@/components/dashboard/SignedInDevices'));
const AccountApiContainer = lazy(() => import('@/components/dashboard/AccountApiContainer'));
const AccountSSHContainer = lazy(() => import('@/components/dashboard/ssh/AccountSSHContainer'));
const ActivityLogContainer = lazy(() => import('@/components/dashboard/activity/ActivityLogContainer'));

const accountRoutes: RouteDefinition[] = [
    {
        route: '',
        path: '',
        name: 'Account',
        component: AccountOverviewContainer,
        end: true,
    },
    {
        route: 'devices',
        path: 'devices',
        name: 'Signed-in devices',
        component: SignedInDevices,
    },
    {
        route: 'api',
        path: 'api',
        name: 'API Credentials',
        component: AccountApiContainer,
    },
    {
        route: 'ssh',
        path: 'ssh',
        name: 'SSH Keys',
        component: AccountSSHContainer,
    },
    {
        route: 'activity',
        path: 'activity',
        name: 'Activity',
        component: ActivityLogContainer,
    },
];

export default accountRoutes;

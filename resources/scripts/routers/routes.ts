import {
    BranchesDown,
    ClockArrowRotateLeft,
    CloudArrowUpIn,
    Database,
    FileText,
    FolderOpen,
    Gear,
    House,
    Persons,
} from '@gravity-ui/icons';
import type { ComponentType, SVGProps } from 'react';
import { lazy } from 'react';

import AccountApiContainer from '@/components/dashboard/AccountApiContainer';
import AccountOverviewContainer from '@/components/dashboard/AccountOverviewContainer';
import ActivityLogContainer from '@/components/dashboard/activity/ActivityLogContainer';
import AccountSSHContainer from '@/components/dashboard/ssh/AccountSSHContainer';
import ModrinthLogo from '@/components/elements/ModrinthLogo';
import ServerActivityLogContainer from '@/components/server/ServerActivityLogContainer';
import DatabasesContainer from '@/components/server/databases/DatabasesContainer';
import NetworkContainer from '@/components/server/network/NetworkContainer';
import ScheduleContainer from '@/components/server/schedules/ScheduleContainer';
import RedirectToSettings from '@/components/server/settings/RedirectToSettings';
import SettingsContainer from '@/components/server/settings/SettingsContainer';
import CreateUserContainer from '@/components/server/users/CreateUserContainer';
import EditUserContainer from '@/components/server/users/EditUserContainer';
import UsersContainer from '@/components/server/users/UsersContainer';

// Each of the router files is already code split out appropriately — so
// all the items above will only be loaded in when that router is loaded.
//
// These specific lazy loaded routes are to avoid loading in heavy screens
// for the server dashboard when they're only needed for specific instances.
const FileEditContainer = lazy(() => import('@/components/server/files/FileEditContainer'));
const ScheduleEditContainer = lazy(() => import('@/components/server/schedules/ScheduleEditContainer'));
// Heavier screens that aren't typically visited on first page load — pulling
// them out of the eager bundle shaves them off the initial JS payload.
// The console (xterm, ~73 KB gz) and file manager were previously eager,
// dragging xterm into the shared server chunk for every server route that
// never opens a terminal; lazy-loading keeps them off the initial payload.
const ServerConsoleContainer = lazy(() => import('@/components/server/console/ServerConsoleContainer'));
const FileManagerContainer = lazy(() => import('@/components/server/files/FileManagerContainer'));
const BackupContainer = lazy(() => import('@/components/server/backups/BackupContainer'));
const ModrinthContainer = lazy(() => import('@/components/server/modrinth/ModrinthContainer'));

// Icon component type that works with Gravity UI icons
type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

// Feature limit types for visibility conditions
export type FeatureLimitKey = 'databases' | 'backups' | 'allocations';

interface RouteDefinition {
    /**
     * Route is the path that will be matched against, this field supports wildcards.
     */
    route: string;
    /**
     * Path is the path that will be used for any navbars or links, do not use wildcards or fancy
     * matchers here. If this field is left undefined, this route will not have a navigation element.
     */
    path?: string;
    // If undefined is passed this route is still rendered into the router itself
    // but no navigation link is displayed in the sub-navigation menu.
    name: string | undefined;
    component: ComponentType;
    end?: boolean;
}

export interface ServerRouteDefinition extends RouteDefinition {
    permission?: string | string[] | null;
    icon?: IconComponent;
    featureLimit?: FeatureLimitKey | 'network';
    /**
     * Hide this nav item unless the server's egg exposes a Minecraft loader
     * (mod/* or plugin/* in egg_features). Used to keep Plugins & Mods out
     * of the sidebar on non-MC servers.
     */
    requiresMinecraft?: boolean;
    isSubRoute?: boolean;
    highlightPatterns?: RegExp[];
    category?: string;
}

interface Routes {
    // All the routes available under "/account"
    account: RouteDefinition[];
    // All the routes available under "/server/:id"
    server: ServerRouteDefinition[];
}

const routes: Routes = {
    account: [
        {
            route: '',
            path: '',
            name: 'Account',
            component: AccountOverviewContainer,
            end: true,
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
    ],
    server: [
        {
            route: '',
            path: '',
            permission: null,
            name: 'Home',
            component: ServerConsoleContainer,
            icon: House,
            end: true,
        },
        {
            route: 'files/*',
            path: 'files',
            permission: 'file.*',
            name: 'Files',
            component: FileManagerContainer,
            icon: FolderOpen,
            category: 'Files & Data',
            highlightPatterns: [/^\/server\/[^/]+\/files(\/.*)?$/],
        },
        {
            route: 'files/:action/*',
            permission: 'file.*',
            name: undefined,
            component: FileEditContainer,
            isSubRoute: true,
        },
        {
            route: 'databases/*',
            path: 'databases',
            permission: 'database.*',
            name: 'Databases',
            component: DatabasesContainer,
            icon: Database,
            featureLimit: 'databases',
            category: 'Files & Data',
            end: true,
        },
        {
            route: 'backups/*',
            path: 'backups',
            permission: 'backup.*',
            name: 'Backups',
            component: BackupContainer,
            icon: CloudArrowUpIn,
            featureLimit: 'backups',
            category: 'Files & Data',
            end: true,
        },
        {
            route: 'network/*',
            path: 'network',
            permission: 'allocation.*',
            name: 'Networking',
            component: NetworkContainer,
            icon: BranchesDown,
            featureLimit: 'network',
            category: 'Configuration',
            end: true,
        },
        {
            route: 'users/*',
            path: 'users',
            permission: 'user.*',
            name: 'Users',
            component: UsersContainer,
            icon: Persons,
            category: 'Management',
            end: true,
        },
        {
            route: 'users/new',
            permission: 'user.*',
            name: undefined,
            component: CreateUserContainer,
            isSubRoute: true,
        },
        {
            route: 'users/:id/edit',
            permission: 'user.*',
            name: undefined,
            component: EditUserContainer,
            isSubRoute: true,
        },
        {
            // Merged into Settings; kept as a redirect so old links still work.
            route: 'startup/*',
            permission: null,
            name: undefined,
            component: RedirectToSettings,
            isSubRoute: true,
        },
        {
            route: 'schedules/*',
            path: 'schedules',
            permission: 'schedule.*',
            name: 'Schedules',
            component: ScheduleContainer,
            icon: ClockArrowRotateLeft,
            category: 'Configuration',
            highlightPatterns: [/^\/server\/[^/]+\/schedules(\/\d+)?$/],
        },
        {
            route: 'schedules/:id/*',
            permission: 'schedule.*',
            name: undefined,
            component: ScheduleEditContainer,
            isSubRoute: true,
        },
        {
            route: 'settings/*',
            path: 'settings',
            permission: [
                'settings.*',
                'file.sftp',
                'startup.read',
                'startup.update',
                'startup.docker-image',
                'startup.software',
            ],
            name: 'Settings',
            component: SettingsContainer,
            icon: Gear,
            category: 'Configuration',
            end: true,
        },
        {
            route: 'activity/*',
            path: 'activity',
            permission: 'activity.*',
            name: 'Audit Log',
            component: ServerActivityLogContainer,
            icon: FileText,
            category: 'Management',
            end: true,
        },
        {
            // Merged into Settings; kept as a redirect so old links still work.
            route: 'shell/*',
            permission: null,
            name: undefined,
            component: RedirectToSettings,
            isSubRoute: true,
        },
        {
            route: 'mods/*',
            path: 'mods',
            permission: ['modrinth.download', 'settings.modrinth'],
            name: 'Plugins & Mods',
            component: ModrinthContainer,
            icon: ModrinthLogo,
            category: 'Files & Data',
            requiresMinecraft: true,
            end: true,
        },
    ],
};

export default routes;

/**
 * Get navigation routes (routes that should appear in sidebar/mobile menu).
 * Filters out sub-routes and routes without names or icons.
 */
export const getServerNavRoutes = (): ServerRouteDefinition[] => {
    return routes.server.filter((route) => route.name && route.icon && !route.isSubRoute);
};

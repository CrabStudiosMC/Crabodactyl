// Modified by Crabodactyl.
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
import { lazy } from 'react';

import type { ServerRouteDefinition } from '@/routers/routeTypes';

import ModrinthLogo from '@/components/elements/ModrinthLogo';

// Route screens stay lazy even after ServerRouter itself has loaded. This keeps
// route-only editors, charts, forms, and format parsers out of the navigation
// shell and gives each route an independent cache boundary.
const ServerConsoleContainer = lazy(() => import('@/components/server/console/ServerConsoleContainer'));
const FileManagerContainer = lazy(() => import('@/components/server/files/FileManagerContainer'));
const FileEditContainer = lazy(() => import('@/components/server/files/FileEditContainer'));
const DatabasesContainer = lazy(() => import('@/components/server/databases/DatabasesContainer'));
const BackupContainer = lazy(() => import('@/components/server/backups/BackupContainer'));
const NetworkContainer = lazy(() => import('@/components/server/network/NetworkContainer'));
const UsersContainer = lazy(() => import('@/components/server/users/UsersContainer'));
const CreateUserContainer = lazy(() => import('@/components/server/users/CreateUserContainer'));
const EditUserContainer = lazy(() => import('@/components/server/users/EditUserContainer'));
const RedirectToSettings = lazy(() => import('@/components/server/settings/RedirectToSettings'));
const ScheduleContainer = lazy(() => import('@/components/server/schedules/ScheduleContainer'));
const ScheduleEditContainer = lazy(() => import('@/components/server/schedules/ScheduleEditContainer'));
const SettingsContainer = lazy(() => import('@/components/server/settings/SettingsContainer'));
const ServerActivityLogContainer = lazy(() => import('@/components/server/ServerActivityLogContainer'));
const ModrinthContainer = lazy(() => import('@/components/server/modrinth/ModrinthContainer'));

const serverRoutes: ServerRouteDefinition[] = [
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
];

export const getServerNavRoutes = (): ServerRouteDefinition[] =>
    serverRoutes.filter((route) => route.name && route.icon && !route.isSubRoute);

export default serverRoutes;

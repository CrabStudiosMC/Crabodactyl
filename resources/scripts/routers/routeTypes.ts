// Modified by Crabodactyl.
import type { ComponentType, SVGProps } from 'react';

export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

export type FeatureLimitKey = 'databases' | 'backups' | 'allocations';

export interface RouteDefinition {
    /** Route matcher used by React Router. */
    route: string;
    /** Navigation path. Omit for routes that should not appear in navigation. */
    path?: string;
    name: string | undefined;
    component: ComponentType;
    end?: boolean;
}

export interface ServerRouteDefinition extends RouteDefinition {
    permission?: string | string[] | null;
    icon?: IconComponent;
    featureLimit?: FeatureLimitKey | 'network';
    requiresMinecraft?: boolean;
    isSubRoute?: boolean;
    highlightPatterns?: RegExp[];
    category?: string;
}

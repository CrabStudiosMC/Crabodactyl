// Modified by Crabodactyl.
'use client';

import { ArrowLeft, ChevronLeft, ChevronRight, Ellipsis } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';
import isEqual from 'react-fast-compare';
import type { RefObject } from 'react';
import {
    Fragment,
    Suspense,
    createRef,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom';

import routes, { type ServerRouteDefinition, getServerNavRoutes } from '@/routers/routes';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import ErrorBoundary from '@/components/elements/ErrorBoundary';
import MainSidebar from '@/components/elements/MainSidebar';
import MainWrapper from '@/components/elements/MainWrapper';
import { ServerMobileMenu } from '@/components/elements/MobileFullScreenMenu';
import MobileTopBar from '@/components/elements/MobileTopBar';
import PermissionRoute from '@/components/elements/PermissionRoute';
import Logo from '@/components/elements/PyroLogo';
import { NotFound, ServerError } from '@/components/elements/ScreenBlock';
import CommandMenu from '@/components/elements/commandk/CmdK';
import ConflictStateRenderer from '@/components/server/ConflictStateRenderer';
import CurrentServerSwitcher from '@/components/server/CurrentServerSwitcher';
import InstallListener from '@/components/server/InstallListener';
import ServerSidebarNavItem from '@/components/server/ServerSidebarNavItem';
import SidebarUserSection from '@/components/server/SidebarUserSection';
import TransferListener from '@/components/server/TransferListener';
import WebsocketHandler from '@/components/server/WebsocketHandler';

import { httpErrorToHuman } from '@/api/http';
import http from '@/api/http';

import { ServerContext } from '@/state/server';

const ServerRouter = () => {
    const params = useParams<'id'>();
    const location = useLocation();

    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const [error, setError] = useState('');

    // Single selector with deep-equal comparator — pulls eight slices in one
    // shot so a single mutation to server.data only triggers one subscriber
    // notification instead of eight independent re-render passes.
    const { id, uuid, inConflictState, serverId, databaseLimit, backupLimit, allocationLimit } =
        ServerContext.useStoreState(
            (state) => ({
                id: state.server.data?.id,
                uuid: state.server.data?.uuid,
                inConflictState: state.server.inConflictState,
                serverId: state.server.data?.internalId,
                databaseLimit: state.server.data?.featureLimits.databases,
                backupLimit: state.server.data?.featureLimits.backups,
                allocationLimit: state.server.data?.featureLimits.allocations,
            }),
            isEqual,
        );
    const getServer = ServerContext.useStoreActions((actions) => actions.server.getServer);
    const clearServerState = ServerContext.useStoreActions((actions) => actions.clearServerState);

    // Mobile menu state
    const [isMobileMenuVisible, setMobileMenuVisible] = useState(false);

    // Desktop sidebar collapse state (persisted)
    const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
        try {
            return localStorage.getItem('pyro:sidebar-collapsed') === '1';
        } catch {
            return false;
        }
    });
    useEffect(() => {
        try {
            localStorage.setItem('pyro:sidebar-collapsed', sidebarCollapsed ? '1' : '0');
        } catch {
            /* ignore */
        }
    }, [sidebarCollapsed]);

    // Scroll tracking for highlight indicator
    const navContainerRef = useRef<HTMLUListElement>(null);
    const [scrollOffset, setScrollOffset] = useState(0);
    const [containerHeight, setContainerHeight] = useState(0);
    const [containerTop, setContainerTop] = useState(0);

    // Get navigation routes from centralized config
    const navRoutes = useMemo(() => getServerNavRoutes(), []);

    // Group nav routes by category in a deterministic display order.
    const navRouteGroups = useMemo(() => {
        const CATEGORY_ORDER: (string | undefined)[] = [undefined, 'Files & Data', 'Configuration', 'Management'];
        const buckets = new Map<string | undefined, ServerRouteDefinition[]>();
        for (const r of navRoutes) {
            const cat = r.category;
            if (!buckets.has(cat)) buckets.set(cat, []);
            buckets.get(cat)!.push(r);
        }
        // Append any unknown categories at the end in first-seen order.
        for (const r of navRoutes) {
            if (!CATEGORY_ORDER.includes(r.category)) CATEGORY_ORDER.push(r.category);
        }
        return CATEGORY_ORDER.filter((c) => buckets.has(c)).map((c) => ({ category: c, routes: buckets.get(c)! }));
    }, [navRoutes]);

    // Create refs dynamically for each navigation route
    const navRefs = useMemo(() => {
        const refs: Record<string, RefObject<HTMLAnchorElement | null>> = {};
        navRoutes.forEach((route) => {
            const key = route.path || 'home';
            refs[key] = createRef<HTMLAnchorElement>();
        });
        return refs;
    }, [navRoutes]);

    const toggleMobileMenu = () => {
        setMobileMenuVisible(!isMobileMenuVisible);
    };

    const closeMobileMenu = () => {
        setMobileMenuVisible(false);
    };

    const onTriggerLogout = () => {
        http.post('/auth/logout').finally(() => {
            // @ts-expect-error this is valid
            window.location = '/';
        });
    };

    const onSelectManageServer = () => {
        window.open(`/admin/servers/view/${serverId}`);
    };

    useEffect(
        () => () => {
            clearServerState();
        },
        [],
    );

    useEffect(() => {
        setError('');

        if (params.id === undefined) {
            return;
        }

        getServer(params.id).catch((error) => {
            console.error(error);
            setError(httpErrorToHuman(error));
        });

        return () => {
            clearServerState();
        };
    }, [params.id]);

    /**
     * Calculate the top position of the highlight indicator based on the current route.
     * Dynamically matches routes using the route config instead of hardcoded paths.
     */
    const calculateTop = (pathname: string): string | number => {
        if (!id) return '0';

        // Center the highlight: (item min-height 36 − highlight height 28) / 2 = 4.
        const HighlightOffset = 4;

        // Find matching route for the current pathname
        for (const route of navRoutes) {
            const key = route.path || 'home';
            const ref = navRefs[key];

            if (!ref?.current) continue;

            const basePath = route.path ? `/server/${id}/${route.path}` : `/server/${id}`;

            // Check if exact match (for routes with end: true)
            if (route.end && pathname === basePath) {
                return ref.current.offsetTop + HighlightOffset;
            }

            // Check highlight patterns if defined
            if (route.highlightPatterns) {
                for (const pattern of route.highlightPatterns) {
                    if (pattern.test(pathname)) {
                        return ref.current.offsetTop + HighlightOffset;
                    }
                }
            }

            // Check if pathname starts with base path (for routes without end)
            if (!route.end && pathname.startsWith(basePath)) {
                return ref.current.offsetTop + HighlightOffset;
            }
        }

        return '0';
    };

    const [top, setTop] = useState<string | number>('0');

    // Recompute the highlight position after the DOM has settled — so that
    // collapsing/expanding the sidebar (which hides category headings via
    // display:none and shifts NavLink offsets) is reflected immediately.
    //
    // Toggle also triggers the sidebar's 200ms width/padding transition AND
    // a 320ms staggered entrance animation on each NavLink (pyro-sidebar-in
    // uses `transform: translateY(-6px) → none`). The first measurement is
    // taken synchronously, then we re-measure once the staggered animations
    // have visually settled so any layout shift the browser only commits
    // mid-transition is picked up.
    useLayoutEffect(() => {
        setTop(calculateTop(location.pathname));
        const t1 = setTimeout(() => setTop(calculateTop(location.pathname)), 220);
        const t2 = setTimeout(() => setTop(calculateTop(location.pathname)), 380);
        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
        };
    }, [location.pathname, sidebarCollapsed, id]);

    const [height, setHeight] = useState('28px');

    useEffect(() => {
        setHeight('22px');
        const timeoutId = setTimeout(() => setHeight('28px'), 200);
        return () => clearTimeout(timeoutId);
    }, [top]);

    // Track scroll position of the nav container
    const handleScroll = useCallback((e: React.UIEvent<HTMLUListElement>) => {
        setScrollOffset(e.currentTarget.scrollTop);
        setContainerHeight(e.currentTarget.clientHeight);
    }, []);

    // Measure container dimensions
    const measureContainer = useCallback(() => {
        if (navContainerRef.current) {
            setContainerHeight(navContainerRef.current.clientHeight);
            setContainerTop(navContainerRef.current.offsetTop);
        }
    }, []);

    // Measure container on mount/update and window resize (debounced)
    useEffect(() => {
        measureContainer();

        let resizeTimeout: ReturnType<typeof setTimeout>;
        const handleResize = () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(measureContainer, 150);
        };

        window.addEventListener('resize', handleResize);
        return () => {
            window.removeEventListener('resize', handleResize);
            clearTimeout(resizeTimeout);
        };
    }, [id, uuid, measureContainer]);

    // Adjust top position based on scroll offset
    const adjustedTop = typeof top === 'number' ? top - scrollOffset : top;

    // Check if the highlighted item is within the visible scroll area
    const isHighlightVisible = useMemo(() => {
        if (typeof top !== 'number' || top === 0) return false;
        if (containerHeight === 0) return true; // Not yet measured, assume visible

        const itemHeight = 36; // Height of a nav item
        // top is relative to sidebar, containerTop is where the scrollable area starts
        const itemTopRelativeToContainer = top - containerTop;
        const itemBottomRelativeToContainer = itemTopRelativeToContainer + itemHeight;

        // Check if item is within the visible scroll window
        const visibleTop = scrollOffset;
        const visibleBottom = scrollOffset + containerHeight;

        return itemBottomRelativeToContainer > visibleTop && itemTopRelativeToContainer < visibleBottom;
    }, [top, scrollOffset, containerHeight, containerTop]);

    /**
     * Get the ref for a specific route by its path key.
     */
    const getRefForRoute = (route: ServerRouteDefinition) => {
        const key = route.path || 'home';
        return navRefs[key];
    };

    return (
        <Fragment key={'server-router'}>
            {!uuid || !id ? (
                error ? (
                    <ServerError title='Something went wrong' message={error} />
                ) : null
            ) : (
                <>
                    {/* Mobile Top Bar */}
                    <MobileTopBar
                        onMenuToggle={toggleMobileMenu}
                        onTriggerLogout={onTriggerLogout}
                        onSelectAdminPanel={onSelectManageServer}
                        rootAdmin={rootAdmin}
                    />

                    {/* Mobile Full Screen Menu */}
                    <ServerMobileMenu
                        isVisible={isMobileMenuVisible}
                        onClose={closeMobileMenu}
                        serverId={id}
                        databaseLimit={databaseLimit}
                        backupLimit={backupLimit}
                        allocationLimit={allocationLimit}
                    />

                    <div className='flex flex-row w-full lg:pt-0 pt-16'>
                        {/* Desktop Sidebar */}
                        <MainSidebar
                            $collapsed={sidebarCollapsed}
                            className='hidden lg:flex lg:relative lg:shrink-0 bg-[#1a1a1a]'
                        >
                            <button
                                type='button'
                                onClick={() => setSidebarCollapsed((c) => !c)}
                                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                                className='absolute top-1/2 -translate-y-1/2 z-10 w-4 h-9 flex items-center justify-center rounded-l-full border border-r-0 border-[rgba(255,255,255,0.08)] bg-transparent text-zinc-500 hover:text-zinc-100 cursor-pointer'
                                style={{ right: 0 }}
                            >
                                {sidebarCollapsed ? (
                                    <ChevronRight width={12} height={12} fill='currentColor' />
                                ) : (
                                    <ChevronLeft width={12} height={12} fill='currentColor' />
                                )}
                            </button>
                            <div className='flex flex-row items-center h-14 pyro-sidebar-anim-logo'>
                                <NavLink to={'/'} className='flex shrink-0 h-14 w-fit pyro-sidebar-collapse-hide'>
                                    <Logo uniqueId='server-desktop-sidebar' />
                                </NavLink>
                                <NavLink
                                    to={'/'}
                                    aria-label='Back to server list'
                                    className='pyro-sidebar-collapse-show items-center justify-center w-full h-10 rounded-md text-zinc-300 hover:text-brand hover:bg-[#ffffff0d] transition-colors'
                                >
                                    <ArrowLeft width={22} height={22} fill='currentColor' />
                                </NavLink>
                            </div>
                            <div
                                aria-hidden
                                className='mt-5 mb-3 bg-[#ffffff33] min-h-[1px] w-6 pyro-sidebar-collapse-hide'
                            ></div>
                            {/* Highlight */}
                            <div
                                className='absolute bg-brand w-[3px] h-7 left-0 rounded-full pointer-events-none'
                                style={{
                                    top: adjustedTop,
                                    height,
                                    opacity: isHighlightVisible ? 1 : 0,
                                    transition:
                                        'linear(0,0.006,0.025 2.8%,0.101 6.1%,0.539 18.9%,0.721 25.3%,0.849 31.5%,0.937 38.1%,0.968 41.8%,0.991 45.7%,1.006 50.1%,1.015 55%,1.017 63.9%,1.001) 390ms',
                                }}
                            />
                            <div
                                className='absolute bg-brand w-12 h-7 blur-2xl left-0 rounded-full pointer-events-none'
                                style={{
                                    top: adjustedTop,
                                    opacity: isHighlightVisible ? 0.5 : 0,
                                    transition: 'all 300ms cubic-bezier(0.34, 1.56, 0.64, 1)',
                                }}
                            />
                            <ul
                                ref={navContainerRef}
                                onScroll={handleScroll}
                                data-pyro-subnav-routes-wrapper=''
                                className='pyro-subnav-routes-wrapper flex-grow overflow-y-auto'
                            >
                                {navRouteGroups.map((group) => (
                                    <Fragment key={group.category ?? '__home'}>
                                        {group.category && (
                                            <li
                                                aria-hidden
                                                className='pyro-subnav-category mt-3 mb-0.5 flex items-center h-5'
                                            >
                                                <span className='pyro-sidebar-collapse-hide text-[11px] font-semibold uppercase tracking-wider text-zinc-500 leading-none'>
                                                    {group.category}
                                                </span>
                                                <span
                                                    aria-hidden
                                                    className='pyro-sidebar-collapse-show w-full h-px bg-[#ffffff22]'
                                                />
                                            </li>
                                        )}
                                        {group.routes.map((route) =>
                                            // The Home route is rendered as the integrated server-name
                                            // switcher (NavLink to Console + chevron dropdown) and sits
                                            // first. We forward its ref so the highlight tracks it, and
                                            // exclude it from the generic item to avoid duplication.
                                            route.path ? (
                                                <ServerSidebarNavItem
                                                    key={route.path}
                                                    ref={getRefForRoute(route)}
                                                    route={route}
                                                    serverId={id}
                                                    onClick={() => {}}
                                                />
                                            ) : (
                                                <CurrentServerSwitcher
                                                    key='home'
                                                    ref={getRefForRoute(route)}
                                                    serverId={id}
                                                    icon={route.icon}
                                                />
                                            ),
                                        )}
                                    </Fragment>
                                ))}
                            </ul>
                            <div className='shrink-0 mt-4 -mx-4 pyro-sidebar-anim-footer'>
                                <SidebarUserSection serverInternalId={serverId} />
                            </div>
                        </MainSidebar>

                        <MainWrapper className='w-full'>
                            <CommandMenu />
                            <InstallListener />
                            <TransferListener />
                            <WebsocketHandler />
                            <OverlayScrollbarsComponent
                                element='main'
                                data-pyro-main=''
                                data-pyro-transitionrouter=''
                                className='relative inset-[1px] w-full h-full rounded-md bg-[#08080875]'
                                options={{
                                    overflow: { x: 'hidden', y: 'scroll' },
                                    paddingAbsolute: true,
                                    scrollbars: {
                                        autoHide: 'leave',
                                        autoHideDelay: 600,
                                        theme: 'os-theme-light',
                                    },
                                }}
                            >
                                {inConflictState &&
                                (!rootAdmin || (rootAdmin && !location.pathname.endsWith(`/server/${id}`))) ? (
                                    <ConflictStateRenderer />
                                ) : (
                                    <ErrorBoundary>
                                        <Routes location={location}>
                                            {routes.server.map(({ route, permission, component: Component }) => (
                                                <Route
                                                    key={route}
                                                    path={route}
                                                    element={
                                                        <PermissionRoute permission={permission ?? undefined}>
                                                            <Suspense fallback={null}>
                                                                <Component />
                                                            </Suspense>
                                                        </PermissionRoute>
                                                    }
                                                />
                                            ))}

                                            <Route path='*' element={<NotFound />} />
                                        </Routes>
                                    </ErrorBoundary>
                                )}
                            </OverlayScrollbarsComponent>
                        </MainWrapper>
                    </div>
                </>
            )}
        </Fragment>
    );
};

export default ServerRouter;

// Modified by Crabodactyl.
import { ChevronLeft, ChevronRight, Ellipsis, FileText, Gear, House, Key, Lock } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { motion } from 'motion/react';
import { Fragment, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';

import accountRoutes from '@/routers/accountRoutes';

import DashboardContainer from '@/components/dashboard/DashboardContainer';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import MainSidebar from '@/components/elements/MainSidebar';
import MainWrapper from '@/components/elements/MainWrapper';
import { DashboardMobileMenu } from '@/components/elements/MobileFullScreenMenu';
import MobileTopBar from '@/components/elements/MobileTopBar';
import Logo from '@/components/elements/PyroLogo';
import { NotFound } from '@/components/elements/ScreenBlock';
import Spinner from '@/components/elements/Spinner';
import CommandMenu from '@/components/elements/commandk/CmdK';
import SidebarUserSection from '@/components/server/SidebarUserSection';

import http from '@/api/http';

const DashboardRouter = () => {
    const location = useLocation();
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);

    // Mobile menu state
    const [isMobileMenuVisible, setMobileMenuVisible] = useState(false);

    // Desktop sidebar collapse state — shared with ServerRouter via localStorage.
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

    const onSelectAdminPanel = () => {
        window.open(`/admin`);
    };

    // Define refs for navigation buttons.
    const NavigationHome = useRef(null);
    const NavigationSettings = useRef(null);
    const NavigationApi = useRef(null);
    const NavigationSSH = useRef(null);
    const NavigationActivity = useRef(null);

    const calculateTop = (pathname: string) => {
        // Get currents of navigation refs.
        const ButtonHome = NavigationHome.current;
        const ButtonSettings = NavigationSettings.current;
        const ButtonApi = NavigationApi.current;
        const ButtonSSH = NavigationSSH.current;
        const ButtonActivity = NavigationActivity.current;

        // Perfectly center the page highlighter with simple math.
        // Height of navigation links (36) minus highlight height (28) equals 8. 8 divided by 2 is 4.
        const HighlightOffset: number = 4;

        if (pathname.endsWith(`/`) && ButtonHome != null) return (ButtonHome as any).offsetTop + HighlightOffset;
        if ((pathname.endsWith('/account') || pathname.endsWith('/account/devices')) && ButtonSettings != null)
            return (ButtonSettings as any).offsetTop + HighlightOffset;
        if (pathname.endsWith('/api') && ButtonApi != null) return (ButtonApi as any).offsetTop + HighlightOffset;
        if (pathname.endsWith('/ssh') && ButtonSSH != null) return (ButtonSSH as any).offsetTop + HighlightOffset;
        if (pathname.endsWith('/activity') && ButtonActivity != null)
            return (ButtonActivity as any).offsetTop + HighlightOffset;
        return '0';
    };

    const [top, setTop] = useState<string | number>('0');

    // Read offsetTop after the DOM is committed so collapsing/expanding the
    // sidebar (and the route change itself) snap the highlight to the correct
    // NavLink position.
    useLayoutEffect(() => {
        setTop(calculateTop(location.pathname));
    }, [location.pathname, sidebarCollapsed]);

    const [height, setHeight] = useState('28px');

    useEffect(() => {
        setHeight('22px');
        const timeoutId = setTimeout(() => setHeight('28px'), 200);
        return () => clearTimeout(timeoutId);
    }, [top]);

    return (
        <Fragment key={'dashboard-router'}>
            {/* Mobile Top Bar */}
            <MobileTopBar
                onMenuToggle={toggleMobileMenu}
                onTriggerLogout={onTriggerLogout}
                onSelectAdminPanel={onSelectAdminPanel}
                rootAdmin={rootAdmin}
            />

            {/* Mobile Full Screen Menu */}
            <DashboardMobileMenu isVisible={isMobileMenuVisible} onClose={closeMobileMenu} />

            <CommandMenu scope='dashboard' />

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
                    <div
                        className='absolute bg-brand w-[3px] h-7 left-0 rounded-full pointer-events-none '
                        style={{
                            top,
                            height,
                            opacity: top === '0' ? 0 : 1,
                            transition:
                                'linear(0,0.006,0.025 2.8%,0.101 6.1%,0.539 18.9%,0.721 25.3%,0.849 31.5%,0.937 38.1%,0.968 41.8%,0.991 45.7%,1.006 50.1%,1.015 55%,1.017 63.9%,1.001) 390ms',
                        }}
                    />
                    <div
                        className='absolute bg-brand w-12 h-7 blur-2xl left-0 rounded-full pointer-events-none'
                        style={{
                            top,
                            opacity: top === '0' ? 0 : 0.5,
                            transition:
                                'top linear(0,0.006,0.025 2.8%,0.101 6.1%,0.539 18.9%,0.721 25.3%,0.849 31.5%,0.937 38.1%,0.968 41.8%,0.991 45.7%,1.006 50.1%,1.015 55%,1.017 63.9%,1.001) 390ms',
                        }}
                    />
                    <div className='relative flex flex-row items-center h-14 pyro-sidebar-anim-logo'>
                        <NavLink to={'/'} className='pyro-sidebar-logo-link flex shrink-0 h-14 w-fit'>
                            <Logo uniqueId='desktop-sidebar' />
                        </NavLink>
                    </div>
                    <div
                        aria-hidden
                        className='mt-5 mb-5 bg-[#ffffff33] min-h-[1px] w-6 pyro-sidebar-collapse-hide'
                    ></div>
                    <ul
                        data-pyro-subnav-routes-wrapper=''
                        className='pyro-subnav-routes-wrapper flex-grow overflow-y-auto'
                    >
                        <NavLink
                            to={'/'}
                            end
                            className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
                            ref={NavigationHome}
                        >
                            <House width={22} height={22} fill='currentColor' />
                            <p className='pyro-sidebar-collapse-hide'>Servers</p>
                        </NavLink>
                        <NavLink
                            to={'/account/api'}
                            end
                            className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
                            ref={NavigationApi}
                        >
                            <Lock width={22} height={22} fill='currentColor' />
                            <p className='pyro-sidebar-collapse-hide'>API Keys</p>
                        </NavLink>
                        <NavLink
                            to={'/account/ssh'}
                            end
                            className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
                            ref={NavigationSSH}
                        >
                            <Key width={22} height={22} fill='currentColor' />
                            <p className='pyro-sidebar-collapse-hide'>SSH Keys</p>
                        </NavLink>
                        <NavLink
                            to={'/account/activity'}
                            end
                            className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
                            ref={NavigationActivity}
                        >
                            <FileText width={22} height={22} fill='currentColor' />
                            <p className='pyro-sidebar-collapse-hide'>Activity</p>
                        </NavLink>
                        <NavLink
                            to={'/account'}
                            end
                            className='flex flex-row items-center transition-colors duration-200 hover:text-brand'
                            ref={NavigationSettings}
                        >
                            <Gear width={22} height={22} fill='currentColor' />
                            <p className='pyro-sidebar-collapse-hide'>Settings</p>
                        </NavLink>
                    </ul>
                    <div className='shrink-0 mt-4 -mx-4 pyro-sidebar-anim-footer'>
                        <SidebarUserSection minimal />
                    </div>
                </MainSidebar>

                <Suspense fallback={<Spinner centered />}>
                    <MainWrapper className='w-full'>
                        <motion.main
                            layoutScroll
                            data-pyro-main=''
                            data-pyro-transitionrouter=''
                            className='relative inset-[1px] w-full h-full overflow-y-auto overflow-x-hidden rounded-md bg-[#08080875]'
                        >
                            <Routes>
                                <Route path='' element={<DashboardContainer />} />

                                {accountRoutes.map(({ route, component: Component }) => (
                                    <Route
                                        key={route}
                                        path={`/account/${route}`.replace('//', '/')}
                                        element={<Component />}
                                    />
                                ))}

                                <Route path='*' element={<NotFound />} />
                            </Routes>
                        </motion.main>
                    </MainWrapper>
                </Suspense>
            </div>
        </Fragment>
    );
};

export default DashboardRouter;

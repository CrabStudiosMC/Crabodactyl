// Modified by Crabodactyl.
import { BarsPlay } from '@gravity-ui/icons';
import { NavLink } from 'react-router-dom';

import Logo from '@/components/elements/PyroLogo';

interface MobileTopBarProps {
    onMenuToggle: () => void;
    // Kept for backwards compatibility with existing call sites. The mobile
    // topbar no longer needs them — logout/admin live in the mobile drawer's
    // user dropdown.
    onTriggerLogout?: () => void;
    onSelectAdminPanel?: () => void;
    rootAdmin?: boolean;
}

const MobileTopBar = ({ onMenuToggle }: MobileTopBarProps) => {
    return (
        <div className='lg:hidden fixed top-0 left-0 right-0 z-50 bg-[#0f0f0f]/95 backdrop-blur-md border-b border-[#ffffff0d] h-16 flex items-center justify-between px-4'>
            <NavLink to={'/'} className='flex shrink-0 h-12 w-fit'>
                <Logo uniqueId='mobile-topbar' />
            </NavLink>

            <button
                onClick={onMenuToggle}
                className='w-10 h-10 flex items-center justify-center rounded-md text-zinc-200 hover:text-white hover:bg-[#ffffff11] active:bg-[#ffffff18] transition-colors cursor-pointer'
                aria-label='Toggle navigation menu'
            >
                <BarsPlay width={22} height={22} fill='currentColor' />
            </button>
        </div>
    );
};

export default MobileTopBar;

// Modified by Crabodactyl.
import { Bars } from '@gravity-ui/icons';
import { NavLink } from 'react-router-dom';

import Logo from '@/components/elements/PyroLogo';

interface MobileTopBarProps {
    onMenuToggle: () => void;
}

const MobileTopBar = ({ onMenuToggle }: MobileTopBarProps) => {
    return (
        <div className='pyro-mobile-nav lg:hidden fixed top-0 left-0 right-0 z-50 bg-black/90 backdrop-blur-xl h-16 flex items-center justify-between pl-5 pr-3'>
            <NavLink to={'/'} className='flex shrink-0 h-12 w-fit'>
                <Logo uniqueId='mobile-topbar' />
            </NavLink>

            <button
                type='button'
                aria-haspopup='dialog'
                onClick={onMenuToggle}
                className='grid size-11 place-items-center text-zinc-200 active:text-brand transition-colors cursor-pointer'
                aria-label='Toggle navigation menu'
            >
                <Bars width={22} height={22} fill='currentColor' />
            </button>
        </div>
    );
};

export default MobileTopBar;

// Modified by Crabodactyl.
// million-ignore
const Logo = ({ className }: { className?: string; uniqueId?: string } = {}) => {
    return (
        <div className={className || 'flex flex-row items-center gap-2.5 h-full'}>
            <img
                src='https://www.crabcraft.net/logo.png'
                alt='CrabCraft'
                className='pyro-sidebar-logo-img h-12 w-auto max-w-full shrink-0 object-contain'
                draggable={false}
            />
            {/* Text hides when the sidebar collapses; the logo image stays. */}
            <div className='pyro-sidebar-collapse-hide flex flex-col justify-center leading-none'>
                <span className='text-[18px] font-bold tracking-tight text-white leading-tight'>CrabCraft</span>
                <span className='text-[12px] font-medium text-zinc-400 leading-tight'>Server panel</span>
            </div>
        </div>
    );
};

export default Logo;

// Modified by Crabodactyl.
// million-ignore
type LogoSize = 'default' | 'lg';

const SIZE_STYLES: Record<LogoSize, { wrapperGap: string; img: string; title: string; subtitle: string }> = {
    // Compact lockup used in the sidebar / nav.
    default: { wrapperGap: 'gap-2.5', img: 'h-12', title: 'text-[18px]', subtitle: 'text-[12px]' },
    // Larger lockup used as the brand "hero" on the auth pages.
    lg: { wrapperGap: 'gap-3', img: 'h-16', title: 'text-2xl', subtitle: 'text-sm' },
};

const Logo = ({
    className,
    size = 'default',
}: { className?: string; size?: LogoSize; uniqueId?: string } = {}) => {
    const styles = SIZE_STYLES[size];

    return (
        <div className={className || `flex flex-row items-center ${styles.wrapperGap} h-full`}>
            <img
                src='https://www.crabcraft.net/logo.png'
                alt='CrabCraft'
                className={`pyro-sidebar-logo-img ${styles.img} w-auto max-w-full shrink-0 object-contain`}
                draggable={false}
            />
            {/* Text hides when the sidebar collapses; the logo image stays. */}
            <div className='pyro-sidebar-collapse-hide flex flex-col justify-center leading-none'>
                <span className={`${styles.title} font-bold tracking-tight text-white leading-tight`}>CrabCraft</span>
                <span className={`${styles.subtitle} font-medium text-zinc-400 leading-tight`}>Server panel</span>
            </div>
        </div>
    );
};

export default Logo;

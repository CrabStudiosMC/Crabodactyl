// Modified by Crabodactyl.
import logoUrl from '@/assets/images/crabcraft-logo.png';

// million-ignore
const Logo = ({ className }: { className?: string; uniqueId?: string } = {}) => {
    return (
        <img
            src={logoUrl}
            alt='CrabCraft'
            className={className || 'flex h-full w-auto shrink-0 object-contain'}
            draggable={false}
        />
    );
};

export default Logo;

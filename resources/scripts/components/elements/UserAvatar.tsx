import { useState } from 'react';

// Minecraft username: 3-16 chars, alphanumeric + underscore. Admin
// usernames like "first.last" or email-style usernames fall back to the
// initial bubble — sending them to the MC head API would just return an
// incorrect Steve.
const MC_USERNAME = /^[A-Za-z0-9_]{3,16}$/;

interface Props {
    /** Username used to look up the Minecraft head. Non-MC names show an initial bubble instead. */
    username: string | null | undefined;
    /** Rendered pixel size — also requested from the head API. */
    size?: number;
    /** Rounded square or full circle. */
    shape?: 'rounded' | 'circle';
    className?: string;
}

const colorFor = (s: string): string => {
    // Stable hue from username so each user gets a consistent color.
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return `hsl(${h % 360}, 35%, 32%)`;
};

const UserAvatar = ({ username, size = 32, shape = 'rounded', className = '' }: Props) => {
    // Always rendered. Tracks whether the MC head image errored so we can
    // hide it and reveal the initial bubble underneath. Also tracks whether
    // it has loaded yet, so we don't show a half-painted image briefly.
    const [imgFailed, setImgFailed] = useState(false);
    const [imgLoaded, setImgLoaded] = useState(false);

    const usable = (username || '').trim();
    const isMc = !!usable && MC_USERNAME.test(usable);
    const showImage = isMc && !imgFailed;
    const requestedSize = Math.max(32, Math.min(256, size * 2));
    const initial = (usable || 'U').charAt(0).toUpperCase();
    const roundedClass = shape === 'circle' ? 'rounded-full' : 'rounded-md';

    return (
        <span
            className={`relative inline-flex items-center justify-center text-zinc-100 font-semibold select-none overflow-hidden ${roundedClass} ${className}`}
            style={{
                width: size,
                height: size,
                background: usable ? colorFor(usable) : '#2a2a2a',
                fontSize: Math.round(size * 0.42),
            }}
            aria-label={usable || 'Unknown user'}
        >
            <span aria-hidden>{initial}</span>
            {showImage && (
                <img
                    src={`https://api.crabstudios.net/v1/renders/${encodeURIComponent(usable)}/avatar?size=${requestedSize}`}
                    alt=''
                    width={size}
                    height={size}
                    loading='lazy'
                    onLoad={() => setImgLoaded(true)}
                    onError={() => setImgFailed(true)}
                    aria-hidden
                    className='absolute inset-0 w-full h-full object-cover transition-opacity duration-150'
                    style={{ opacity: imgLoaded ? 1 : 0 }}
                />
            )}
        </span>
    );
};

export default UserAvatar;

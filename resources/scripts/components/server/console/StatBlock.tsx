// Modified by Crabodactyl.
import clsx from 'clsx';

import CopyOnClick from '@/components/elements/CopyOnClick';

import styles from './style.module.css';

interface StatBlockProps {
    title: string;
    copyOnClick?: string;
    children: React.ReactNode;
    className?: string;
    /**
     * Tighter padding + smaller value text — used by the server-home stat
     * row so five stats (IP, CPU, RAM, Storage, Uptime) fit on one line.
     */
    compact?: boolean;
}

const StatBlock = ({ title, copyOnClick, className, children, compact = false }: StatBlockProps) => {
    return (
        <CopyOnClick text={copyOnClick}>
            <div
                className={clsx(
                    'bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl hover:border-[#ffffff20] transition-all duration-150 group shadow-sm',
                    compact ? 'px-3 py-2 sm:px-3.5 sm:py-2.5' : 'p-3 sm:p-4',
                    className,
                )}
            >
                <div
                    className={clsx(
                        'flex flex-col justify-center overflow-hidden w-full',
                        copyOnClick ? 'cursor-pointer' : 'cursor-default',
                    )}
                >
                    <p
                        className={clsx(
                            'leading-tight text-zinc-400 uppercase tracking-wide font-medium',
                            compact ? 'text-[10px] mb-1' : 'text-xs mb-2',
                        )}
                    >
                        {title}
                    </p>
                    <div
                        className={clsx(
                            'font-bold leading-tight tracking-tight w-full truncate text-zinc-100 group-hover:text-white transition-colors duration-150',
                            compact ? 'text-sm sm:text-base' : 'text-lg sm:text-xl',
                        )}
                    >
                        {children}
                    </div>
                </div>
            </div>
        </CopyOnClick>
    );
};

export default StatBlock;

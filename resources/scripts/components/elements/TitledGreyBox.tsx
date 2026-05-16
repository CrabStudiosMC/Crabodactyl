// Modified by Crabodactyl.
import { memo } from 'react';
import isEqual from 'react-fast-compare';

import { cn } from '@/lib/utils';

interface Props {
    title?: string | React.ReactNode;
    className?: string;
    children: React.ReactNode;
}

const TitledGreyBox = ({ title, children, className }: Props) => (
    <div
        className={cn(
            'relative rounded-xl overflow-hidden shadow-sm border-[1px] border-[#ffffff12] bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] p-6',
            className,
        )}
    >
        {title && (
            <div>
                {typeof title === 'string' ? (
                    <h3 className='text-xl font-extrabold tracking-tight mb-6'>{title}</h3>
                ) : (
                    title
                )}
            </div>
        )}
        <div className='w-full h-full'>{children}</div>
    </div>
);

export default memo(TitledGreyBox, isEqual);

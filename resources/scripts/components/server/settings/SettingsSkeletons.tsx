// Fixed-height skeletons for the Startup and Software settings cards. They
// reserve the same vertical space the loaded content occupies so the page
// doesn't jump when the async chunk + data fetch resolve. Shared between the
// Suspense fallback (chunk load) and each container's own data-loading branch
// so the transition between the two is seamless.

const Bar = ({ className = '' }: { className?: string }) => (
    <div className={`animate-pulse rounded-md bg-[#ffffff0d] ${className}`} />
);

export const StartupSkeleton = () => (
    <div className='space-y-6'>
        {/* Docker image row */}
        <div className='space-y-2'>
            <Bar className='h-3.5 w-28' />
            <Bar className='h-11 w-full' />
        </div>
        {/* Startup + processed command, side by side */}
        <div className='grid grid-cols-1 lg:grid-cols-2 gap-4'>
            <div className='space-y-2'>
                <Bar className='h-3.5 w-32' />
                <Bar className='h-28 w-full' />
            </div>
            <div className='space-y-2'>
                <Bar className='h-3.5 w-36' />
                <Bar className='h-28 w-full' />
            </div>
        </div>
        {/* Server Variables box — the tallest part; sized for a typical
            Minecraft egg (~6 variables in a two-column grid). */}
        <div className='rounded-xl border border-[#ffffff12] p-4 space-y-4'>
            <Bar className='h-4 w-40' />
            <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className='space-y-2'>
                        <Bar className='h-3 w-24' />
                        <Bar className='h-10 w-full' />
                    </div>
                ))}
            </div>
        </div>
        <Bar className='h-3.5 w-44' />
    </div>
);

export const SoftwareSkeleton = () => (
    <div className='space-y-4'>
        <Bar className='h-5 w-48' />
        <Bar className='h-24 w-full' />
        <div className='flex justify-end'>
            <Bar className='h-9 w-36' />
        </div>
    </div>
);

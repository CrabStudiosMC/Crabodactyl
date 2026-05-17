import { Check } from '@gravity-ui/icons';
import { Fragment } from 'react';

interface Step {
    id: string;
    label: string;
}

interface Props {
    steps: Step[];
    currentStepId: string;
}

/**
 * Animated multi-step progress indicator for the Software change wizard.
 *
 * Instead of one continuous track passing behind the dots (which then shows
 * through transparent / partially-transparent circles), the track is broken
 * into segments between each pair of dots. Segments before the current step
 * are filled and animated; the dot has nothing behind it to bleed through.
 */
const SoftwareStepper = ({ steps, currentStepId }: Props) => {
    const currentIndex = Math.max(
        0,
        steps.findIndex((s) => s.id === currentStepId),
    );

    return (
        <div className='w-full select-none'>
            <div className='flex items-center justify-between gap-2'>
                {steps.map((step, i) => {
                    const isComplete = i < currentIndex;
                    const isActive = i === currentIndex;
                    // Segment to the RIGHT of this dot. Filled if the *next*
                    // step is already reached (i.e. we're past it). The
                    // segment leading INTO the active dot animates.
                    const segmentFilled = i < currentIndex;
                    const segmentAnimated = i === currentIndex - 1;

                    return (
                        <Fragment key={step.id}>
                            <div
                                className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center border ${
                                    isComplete || isActive
                                        ? 'bg-brand border-brand text-white'
                                        : 'bg-[#ffffff08] border-[#ffffff18]'
                                }`}
                            >
                                {isComplete && <Check width={14} height={14} fill='currentColor' />}
                            </div>

                            {i < steps.length - 1 && (
                                <div className='flex-1 h-1.5 bg-[#ffffff10] rounded-full overflow-hidden'>
                                    {segmentFilled && (
                                        <div
                                            className='relative h-full rounded-full'
                                            style={{
                                                background:
                                                    'linear-gradient(90deg, color-mix(in srgb, var(--color-brand) 80%, transparent) 0%, var(--color-brand) 100%)',
                                                boxShadow:
                                                    '0 0 12px color-mix(in srgb, var(--color-brand) 60%, transparent)',
                                            }}
                                        >
                                            {segmentAnimated && (
                                                <>
                                                    <div
                                                        aria-hidden
                                                        className='absolute inset-0 rounded-full opacity-50 mix-blend-overlay'
                                                        style={{
                                                            backgroundImage:
                                                                'linear-gradient(45deg, rgba(255,255,255,0.35) 25%, transparent 25%, transparent 50%, rgba(255,255,255,0.35) 50%, rgba(255,255,255,0.35) 75%, transparent 75%, transparent)',
                                                            backgroundSize: '24px 24px',
                                                            animation: 'pyro-progress-stripes 1.2s linear infinite',
                                                        }}
                                                    />
                                                    <div
                                                        aria-hidden
                                                        className='absolute inset-y-0 w-1/3 rounded-full'
                                                        style={{
                                                            background:
                                                                'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)',
                                                            animation: 'pyro-progress-shimmer 2.4s linear infinite',
                                                        }}
                                                    />
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </Fragment>
                    );
                })}
            </div>

            {/* Labels */}
            <div className='mt-1.5 flex justify-between'>
                {steps.map((step, i) => {
                    const isComplete = i < currentIndex;
                    const isActive = i === currentIndex;
                    return (
                        <span
                            key={step.id}
                            className={`text-[11px] uppercase tracking-wide font-semibold transition-colors ${
                                isActive ? 'text-zinc-100' : isComplete ? 'text-zinc-300' : 'text-zinc-500'
                            }`}
                            style={{
                                width: '56px',
                                textAlign: i === 0 ? 'left' : i === steps.length - 1 ? 'right' : 'center',
                                marginLeft: i === 0 ? '-14px' : undefined,
                                marginRight: i === steps.length - 1 ? '-14px' : undefined,
                            }}
                        >
                            {step.label}
                        </span>
                    );
                })}
            </div>
        </div>
    );
};

export default SoftwareStepper;

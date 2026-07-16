'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';

import { useCommonChart } from './common-context';
import { cn } from './lib';
import { rgb } from './palette';

export type TooltipVariant = 'default' | 'frosted-glass';

const VARIANT: Record<TooltipVariant, string> = {
    default: 'bg-[#181818]',
    'frosted-glass': 'bg-[#181818]',
};

/**
 * Floating hover tooltip. Reads the shared common context so it works in every
 * chart family. It glides between points and fades in/out (instead of snapping),
 * and dims unselected series/slices.
 */
export function Tooltip({
    labelKey,
    valueFormatter,
    variant = 'default',
}: {
    labelKey?: string;
    valueFormatter?: (value: number, name: string) => string;
    variant?: TooltipVariant;
}) {
    const chart = useCommonChart();
    const show = chart.ready && chart.hoverIndex != null;

    // Retain the last hovered index so the card keeps its content while fading
    // out — adjust-state-during-render (no refs in render).
    const [lastIndex, setLastIndex] = useState(0);
    if (chart.hoverIndex != null && chart.hoverIndex !== lastIndex) {
        setLastIndex(chart.hoverIndex);
    }
    const index = chart.hoverIndex ?? lastIndex;

    const heading = chart.heading(index, labelKey);
    const items = chart.itemsAt(index);

    return (
        <AnimatePresence>
            {show && items.length > 0 && (
                <motion.div
                    key='dither-tooltip'
                    initial={{
                        opacity: 0,
                        x: '-50%',
                        y: '-115%',
                        top: chart.tooltipTop,
                        left: chart.tooltipLeft,
                    }}
                    animate={{
                        opacity: 1,
                        x: '-50%',
                        y: '-115%',
                        top: chart.tooltipTop,
                        left: chart.tooltipLeft,
                    }}
                    exit={{ opacity: 0 }}
                    transition={{
                        type: 'spring',
                        stiffness: 520,
                        damping: 38,
                        mass: 0.6,
                    }}
                    className={cn(
                        'pointer-events-none absolute z-50 w-max overflow-hidden rounded-lg border border-[#ffffff14] p-1.5 ring-1 ring-inset ring-[#ffffff06] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)]',
                        VARIANT[variant],
                    )}
                >
                    {heading && <div className='px-2 py-1 text-xs font-medium text-zinc-400'>{heading}</div>}
                    <div className='flex flex-col'>
                        {items.map((item) => (
                            <div
                                key={item.name}
                                className='flex items-center gap-2 rounded-md px-2 py-1 text-xs font-medium text-zinc-100'
                                style={{ opacity: item.dimmed ? 0.4 : 1 }}
                            >
                                <span
                                    className='size-2 rounded-[1px]'
                                    style={{ backgroundColor: rgb(item.seed.fill) }}
                                />
                                <span className='whitespace-nowrap text-zinc-400'>{item.label}</span>
                                <span className='ml-auto shrink-0 whitespace-nowrap pl-3 font-semibold tabular-nums text-zinc-100'>
                                    {valueFormatter
                                        ? valueFormatter(item.value, item.name)
                                        : item.value.toLocaleString()}
                                </span>
                            </div>
                        ))}
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

Tooltip.chartLayer = 'dom' as const;

import { dashOffset, gaugeColor, gaugeRatio } from '@/lib/gauge';

const RADIUS = 24;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS; // ~150.8

interface RingGaugeProps {
    /** Current usage (same unit as `max`). */
    value: number;
    /** Limit. <= 0 means unlimited — the ring renders empty and the center shows —. */
    max: number;
    label: string;
    /** Override the centered percentage (CPU passes its raw percent here). */
    displayPercent?: number;
    /** Force the red alarm color regardless of ratio. */
    alarm?: boolean;
}

// million-ignore -- Million's compiler optimizes components above its complexity
// threshold and mangles raw inline SVG (<circle>/<text>): it creates the nodes in the
// HTML namespace, so React warns "tag <circle> unrecognized" and the ring never updates.
// This directive MUST sit on the component declaration — Million's shouldBeIgnored()
// only walks UP the AST, so a file-top comment (on the imports) is never seen.
const RingGauge = ({ value, max, label, displayPercent, alarm }: RingGaugeProps) => {
    const unlimited = !max || max <= 0;
    const ratio = gaugeRatio(value, max);
    const color = alarm ? '#ef4444' : gaugeColor(ratio);

    const centerText =
        displayPercent !== undefined ? `${displayPercent}%` : unlimited ? '—' : `${Math.round(ratio * 100)}%`;

    return (
        <div className='flex flex-col items-center text-center'>
            <svg width={40} height={40} viewBox='0 0 60 60'>
                <circle cx={30} cy={30} r={RADIUS} fill='none' stroke='#ffffff12' strokeWidth={6} />
                {!unlimited && (
                    <circle
                        cx={30}
                        cy={30}
                        r={RADIUS}
                        fill='none'
                        stroke={color}
                        strokeWidth={6}
                        strokeLinecap='round'
                        strokeDasharray={CIRCUMFERENCE}
                        strokeDashoffset={dashOffset(ratio, CIRCUMFERENCE)}
                        transform='rotate(-90 30 30)'
                        className='transition-all duration-500 ease-out'
                    />
                )}
                <text
                    x={30}
                    y={35}
                    textAnchor='middle'
                    fontSize={14}
                    className={`font-extrabold ${unlimited && displayPercent === undefined ? 'fill-zinc-500' : 'fill-zinc-100'}`}
                >
                    {centerText}
                </text>
            </svg>
            <span className='mt-1 text-[9px] font-bold uppercase tracking-wider text-zinc-400'>{label}</span>
        </div>
    );
};

export default RingGauge;

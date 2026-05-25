/**
 * Shared math for resource bars and ring gauges so the two stay in lockstep.
 */

/** Clamp value/max into [0, 1]. Returns 0 when max is unlimited (<= 0) or falsy. */
export function gaugeRatio(value: number, max: number): number {
    if (!max || max <= 0) return 0;
    return Math.min(1, Math.max(0, value / max));
}

/** Usage color by ratio: >=0.9 red, >=0.7 amber, otherwise green. */
export function gaugeColor(ratio: number): string {
    if (ratio >= 0.9) return '#ef4444';
    if (ratio >= 0.7) return '#f59e0b';
    return '#43C760';
}

/** SVG stroke-dashoffset for a ring of the given circumference at the given ratio. */
export function dashOffset(ratio: number, circumference: number): number {
    const clamped = Math.min(1, Math.max(0, ratio));
    return circumference * (1 - clamped);
}

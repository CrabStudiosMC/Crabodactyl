// Modified by Crabodactyl.
import { Area } from '@dither/area';
import { AreaChart } from '@dither/area-chart';
import { Grid } from '@dither/grid';
import { Legend } from '@dither/legend';
import { Tooltip } from '@dither/tooltip';
import { YAxis } from '@dither/y-axis';
import { useCallback, useEffect, useRef, useState } from 'react';

import ChartBlock from '@/components/server/console/ChartBlock';
import { SocketEvent } from '@/components/server/events';

import { ServerContext } from '@/state/server';

import useWebsocketEvent from '@/plugins/useWebsocketEvent';

const ANIMATION_TIMING_FUNCTION =
    'linear(0,0.01,0.04 1.6%,0.161 3.3%,0.816 9.4%,1.046,1.189 14.4%,1.231,1.254 17%,1.259,1.257 18.6%,1.236,1.194 22.3%,1.057 27%,0.999 29.4%,0.955 32.1%,0.942,0.935 34.9%,0.933,0.939 38.4%,1 47.3%,1.011,1.017 52.6%,1.016 56.4%,1 65.2%,0.996 70.2%,1.001 87.2%,1)';
const SAMPLE_COUNT = 20;
const CHART_MARGINS = { top: 8, right: 8, bottom: 6, left: 28 };
const MEMORY_CHART_MARGINS = { ...CHART_MARGINS, left: 44 };
const NETWORK_CHART_MARGINS = { ...CHART_MARGINS, left: 46 };

interface MetricSample {
    sample: number;
    cpu: number;
    memory: number;
    networkIn: number;
    networkOut: number;
}

interface SocketStats {
    cpu_absolute: number;
    memory_bytes: number;
    network?: {
        rx_bytes: number;
        tx_bytes: number;
    };
}

const emptySamples = (): MetricSample[] =>
    Array.from({ length: SAMPLE_COUNT }, (_, sample) => ({
        sample,
        cpu: 0,
        memory: 0,
        networkIn: 0,
        networkOut: 0,
    }));

const CPU_CONFIG = { cpu: { label: 'CPU', color: 'orange' as const } };
const MEMORY_CONFIG = { memory: { label: 'RAM', color: 'purple' as const } };
const NETWORK_CONFIG = {
    networkIn: { label: 'Inbound', color: 'orange' as const },
    networkOut: { label: 'Outbound', color: 'blue' as const },
};

const RATE_BASE = 1000;
const RATE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
const MEGABYTE = 1_000_000;
const GIGABYTE = 1_000_000_000;
const formatCompactNumber = (value: number): string => Number(value.toFixed(1)).toLocaleString();
const formatMemory = (bytes: number): string =>
    bytes >= GIGABYTE
        ? `${formatCompactNumber(bytes / GIGABYTE)} GB`
        : `${Math.round(bytes / MEGABYTE).toLocaleString()} MB`;
const formatRate = (value: number): string => {
    const bytes = Math.max(0, value);
    let unit =
        bytes > 0 ? Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(RATE_BASE)), 0), RATE_UNITS.length - 1) : 0;
    let scaled = bytes / RATE_BASE ** unit;

    if (unit < RATE_UNITS.length - 1 && Math.round(scaled) >= RATE_BASE) {
        scaled /= RATE_BASE;
        unit += 1;
    }

    const decimals = unit >= 2 ? 1 : 0;
    return `${Number(scaled.toFixed(decimals)).toLocaleString()} ${RATE_UNITS[unit]}/s`;
};

const StatGraphs = () => {
    const status = ServerContext.useStoreState((state) => state.status.value);
    const previous = useRef<Record<'tx' | 'rx', number>>({ tx: -1, rx: -1 });
    const [samples, setSamples] = useState<MetricSample[]>(emptySamples);
    const [networkLegendTarget, setNetworkLegendTarget] = useState<HTMLDivElement | null>(null);

    useEffect(() => {
        if (status === 'offline') {
            setSamples(emptySamples());
            previous.current = { tx: -1, rx: -1 };
        }
    }, [status]);

    const onStats = useCallback((data: string) => {
        let values: SocketStats;
        try {
            values = JSON.parse(data) as SocketStats;
        } catch {
            return;
        }

        const rxBytes = Number(values.network?.rx_bytes ?? 0);
        const txBytes = Number(values.network?.tx_bytes ?? 0);
        const networkIn = previous.current.rx < 0 ? 0 : Math.max(0, rxBytes - previous.current.rx);
        const networkOut = previous.current.tx < 0 ? 0 : Math.max(0, txBytes - previous.current.tx);
        previous.current = { tx: txBytes, rx: rxBytes };

        setSamples((current) => [
            ...current.slice(1),
            {
                sample: (current.at(-1)?.sample ?? 0) + 1,
                cpu: Number(values.cpu_absolute.toFixed(2)),
                memory: Math.floor(values.memory_bytes),
                networkIn,
                networkOut,
            },
        ]);
    }, []);

    useWebsocketEvent(SocketEvent.STATS, onStats);

    const graphProps = {
        data: samples,
        animate: true,
        animateOnDataChange: false,
        bloom: 'aura' as const,
        bloomOnHover: true,
        stackType: 'stacked' as const,
        margins: CHART_MARGINS,
    };

    return (
        <>
            <div
                className='relative z-0 skeleton-anim-2 hover:z-20'
                style={{ animationDelay: '80ms', animationTimingFunction: ANIMATION_TIMING_FUNCTION }}
            >
                <ChartBlock title={'CPU'}>
                    <AreaChart {...graphProps} config={CPU_CONFIG}>
                        <Grid />
                        <YAxis
                            tickCount={3}
                            tickMargin={4}
                            tickFormatter={(value) => `${formatCompactNumber(value)}%`}
                        />
                        <Tooltip valueFormatter={(value) => `${value.toFixed(2)}%`} />
                        <Area dataKey='cpu' variant='gradient' />
                    </AreaChart>
                </ChartBlock>
            </div>
            <div
                className='relative z-0 skeleton-anim-2 hover:z-20'
                style={{ animationDelay: '100ms', animationTimingFunction: ANIMATION_TIMING_FUNCTION }}
            >
                <ChartBlock title={'RAM'}>
                    <AreaChart {...graphProps} config={MEMORY_CONFIG} margins={MEMORY_CHART_MARGINS}>
                        <Grid />
                        <YAxis tickCount={3} tickMargin={4} tickFormatter={formatMemory} />
                        <Tooltip valueFormatter={formatMemory} />
                        <Area dataKey='memory' variant='gradient' />
                    </AreaChart>
                </ChartBlock>
            </div>
            <div
                className='relative z-0 skeleton-anim-2 hover:z-20'
                style={{ animationDelay: '120ms', animationTimingFunction: ANIMATION_TIMING_FUNCTION }}
            >
                <ChartBlock title={'Network Activity'} legend={<div ref={setNetworkLegendTarget} />}>
                    <AreaChart {...graphProps} config={NETWORK_CONFIG} margins={NETWORK_CHART_MARGINS}>
                        <Grid />
                        <YAxis tickCount={3} tickMargin={4} tickFormatter={formatRate} />
                        {networkLegendTarget && <Legend isClickable inline portalContainer={networkLegendTarget} />}
                        <Tooltip valueFormatter={formatRate} />
                        <Area dataKey='networkIn' variant='gradient' />
                        <Area dataKey='networkOut' variant='gradient' />
                    </AreaChart>
                </ChartBlock>
            </div>
        </>
    );
};

export default StatGraphs;

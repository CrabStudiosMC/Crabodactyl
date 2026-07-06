import { useCallback, useEffect, useRef, useState } from 'react';

import StatBlock from '@/components/server/console/StatBlock';
import { SocketEvent, SocketRequest } from '@/components/server/events';

import { bytesToString } from '@/lib/formatters';

import { ServerContext } from '@/state/server';

import useWebsocketEvent from '@/plugins/useWebsocketEvent';

interface NetworkStats {
    rx: number;
    tx: number;
    rxRate: number | null;
    txRate: number | null;
}

/** Muted inline suffix, same pattern as the limit text on the console stat row. */
const Muted = ({ children }: { children: React.ReactNode }) => (
    <span className='ml-1 text-zinc-500 text-sm font-normal'>{children}</span>
);

/**
 * Node/location context plus live network throughput for the server, rendered
 * with the same StatBlock cards as the server-home stat row (IP, CPU, RAM,
 * Storage, Uptime). The daemon's stats websocket event carries cumulative
 * rx/tx byte counters (since container start); rates are derived from the
 * delta between two consecutive samples.
 */
const NetworkStatsTiles = () => {
    const node = ServerContext.useStoreState((state) => state.server.data!.node);
    const nodeFqdn = ServerContext.useStoreState((state) => state.server.data!.sftpDetails.ip);
    const nodeUnderMaintenance = ServerContext.useStoreState((state) => state.server.data!.isNodeUnderMaintenance);
    const location = ServerContext.useStoreState((state) => state.server.data!.location);
    const status = ServerContext.useStoreState((state) => state.status.value);
    const connected = ServerContext.useStoreState((state) => state.socket.connected);
    const instance = ServerContext.useStoreState((state) => state.socket.instance);

    const [stats, setStats] = useState<NetworkStats>({ rx: 0, tx: 0, rxRate: null, txRate: null });
    const previous = useRef<{ rx: number; tx: number; at: number } | null>(null);

    useEffect(() => {
        if (!connected || !instance) return;
        instance.send(SocketRequest.SEND_STATS);
    }, [instance, connected]);

    const onStats = useCallback((data: string) => {
        let parsed: any;
        try {
            parsed = JSON.parse(data);
        } catch {
            return;
        }
        const rx = parsed.network?.rx_bytes ?? 0;
        const tx = parsed.network?.tx_bytes ?? 0;
        const now = Date.now();
        const prev = previous.current;
        previous.current = { rx, tx, at: now };

        // Rates need two samples. The counters reset when the container
        // restarts; skip that interval instead of showing a negative rate.
        let rxRate: number | null = null;
        let txRate: number | null = null;
        if (prev && now > prev.at && rx >= prev.rx && tx >= prev.tx) {
            const seconds = (now - prev.at) / 1000;
            rxRate = (rx - prev.rx) / seconds;
            txRate = (tx - prev.tx) / seconds;
        }
        setStats({ rx, tx, rxRate, txRate });
    }, []);

    useWebsocketEvent(SocketEvent.STATS, onStats);

    const offline = status === 'offline' || status === null;

    return (
        <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6'>
            <StatBlock title={'Node'} compact>
                {node}
                {nodeUnderMaintenance ? (
                    <Muted>
                        <span className='text-amber-300'>Under maintenance</span>
                    </Muted>
                ) : (
                    <Muted>{nodeFqdn}</Muted>
                )}
            </StatBlock>
            <StatBlock title={'Location'} compact>
                {location.short || '—'}
                {location.long && <Muted>{location.long}</Muted>}
            </StatBlock>
            <StatBlock title={'Inbound'} compact>
                {offline ? (
                    <span className='text-zinc-400'>Offline</span>
                ) : (
                    <>
                        {bytesToString(stats.rxRate ?? 0)}/s
                        <Muted>{bytesToString(stats.rx)} total</Muted>
                    </>
                )}
            </StatBlock>
            <StatBlock title={'Outbound'} compact>
                {offline ? (
                    <span className='text-zinc-400'>Offline</span>
                ) : (
                    <>
                        {bytesToString(stats.txRate ?? 0)}/s
                        <Muted>{bytesToString(stats.tx)} total</Muted>
                    </>
                )}
            </StatBlock>
        </div>
    );
};

export default NetworkStatsTiles;

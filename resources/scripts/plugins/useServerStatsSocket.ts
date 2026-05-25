import { useEffect, useRef, useState } from 'react';

import { Server } from '@/api/server/getServer';
import { ServerPowerState, ServerStats } from '@/api/server/getServerResourceUsage';
import getWebsocketToken from '@/api/server/getWebsocketToken';

import { SocketEvent, SocketRequest } from '@/components/server/events';

import { Websocket } from '@/plugins/Websocket';

interface DaemonStats {
    cpu_absolute: number;
    memory_bytes: number;
    disk_bytes: number;
    network?: { rx_bytes: number; tx_bytes: number };
    uptime?: number;
    state?: ServerPowerState;
}

const EMPTY: ServerStats = {
    status: 'offline',
    isSuspended: false,
    isInstalling: false,
    memoryUsageInBytes: 0,
    cpuUsagePercent: 0,
    diskUsageInBytes: 0,
    networkRxInBytes: 0,
    networkTxInBytes: 0,
    uptime: 0,
};

// Streams a single server's resource usage over the Elytra websocket (the same
// channel the server console uses), updating as fast as the daemon pushes stats
// rather than on a fixed HTTP poll. The socket is opened lazily the first time
// the row scrolls into view and kept until the component unmounts.
function useServerStatsSocket<T extends HTMLElement = HTMLElement>(server: Server) {
    const [stats, setStats] = useState<ServerStats | null>(null);
    const containerRef = useRef<T>(null);
    const socketRef = useRef<Websocket | null>(null);
    const updatingTokenRef = useRef(false);

    // Suspended / installing / transferring / restoring servers have no live
    // stats to stream, so there's nothing to connect for.
    const canConnect =
        server.status !== 'suspended' &&
        server.status !== 'installing' &&
        server.status !== 'restoring_backup' &&
        !server.isTransferring;

    useEffect(() => {
        const el = containerRef.current;
        if (!canConnect || !el) {
            return;
        }

        const connect = () => {
            if (socketRef.current) {
                return;
            }

            const socket = new Websocket();
            socketRef.current = socket;

            const updateToken = () => {
                if (updatingTokenRef.current) {
                    return;
                }

                updatingTokenRef.current = true;
                getWebsocketToken(server.uuid)
                    .then((data) => socket.setToken(data.token, true))
                    .catch((error) => console.error(error))
                    .finally(() => {
                        updatingTokenRef.current = false;
                    });
            };

            socket.on('auth success', () => socket.send(SocketRequest.SEND_STATS));
            socket.on('token expiring', updateToken);
            socket.on('token expired', updateToken);
            socket.on('daemon error', (message) => console.warn('Got error message from daemon socket:', message));

            socket.on(SocketEvent.STATUS, (status: ServerPowerState) => {
                setStats((prev) => ({ ...(prev ?? EMPTY), status }));
            });

            socket.on(SocketEvent.STATS, (data: string) => {
                let parsed: DaemonStats;
                try {
                    parsed = JSON.parse(data);
                } catch {
                    return;
                }

                setStats((prev) => ({
                    ...(prev ?? EMPTY),
                    status: parsed.state ?? prev?.status ?? EMPTY.status,
                    cpuUsagePercent: parsed.cpu_absolute,
                    memoryUsageInBytes: parsed.memory_bytes,
                    diskUsageInBytes: parsed.disk_bytes,
                    networkRxInBytes: parsed.network?.rx_bytes ?? 0,
                    networkTxInBytes: parsed.network?.tx_bytes ?? 0,
                    uptime: parsed.uptime ?? 0,
                }));
            });

            getWebsocketToken(server.uuid)
                .then((data) => socket.setToken(data.token).connect(data.socket))
                .catch((error) => console.error(error));
        };

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    observer.disconnect();
                    connect();
                }
            },
            { rootMargin: '200px' },
        );
        observer.observe(el);

        return () => {
            observer.disconnect();
            if (socketRef.current) {
                socketRef.current.removeAllListeners();
                socketRef.current.close();
                socketRef.current = null;
            }
        };
    }, [server.uuid, canConnect]);

    return { stats, containerRef };
}

export default useServerStatsSocket;

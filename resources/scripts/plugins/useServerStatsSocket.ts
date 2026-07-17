import { useEffect, useRef, useState } from 'react';

import { SocketEvent, SocketRequest } from '@/components/server/events';

import { Server } from '@/api/server/getServer';
import { ServerPowerState, ServerStats } from '@/api/server/getServerResourceUsage';
import getWebsocketToken from '@/api/server/getWebsocketToken';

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

const OFFSCREEN_DISCONNECT_DELAY = 15_000;
const TOKEN_RETRY_BASE_DELAY = 5_000;
const TOKEN_RETRY_MAX_DELAY = 30_000;

// Streams a single server's resource usage over the Elytra websocket (the same
// channel the server console uses), updating as fast as the daemon pushes stats
// rather than on a fixed HTTP poll. The socket is opened lazily the first time
// the row scrolls near the viewport. Connections that remain offscreen are
// closed after a short grace period so long dashboards have a bounded number
// of active sockets without reconnecting during small/quick scrolls.
function useServerStatsSocket<T extends HTMLElement = HTMLElement>(server: Server) {
    const [stats, setStats] = useState<ServerStats | null>(null);
    const containerRef = useRef<T>(null);
    const socketRef = useRef<Websocket | null>(null);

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
            setStats(null);
            return;
        }

        setStats(null);

        let disposed = false;
        let isNearViewport = false;
        let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectDelay = TOKEN_RETRY_BASE_DELAY;

        const cancelDisconnect = () => {
            if (disconnectTimer !== undefined) {
                clearTimeout(disconnectTimer);
                disconnectTimer = undefined;
            }
        };

        const cancelReconnect = () => {
            if (reconnectTimer !== undefined) {
                clearTimeout(reconnectTimer);
                reconnectTimer = undefined;
            }
        };

        const disconnect = () => {
            cancelDisconnect();
            cancelReconnect();
            const socket = socketRef.current;
            if (socket) {
                socketRef.current = null;
                socket.removeAllListeners();
                socket.close();
            }

            if (!disposed) setStats(null);
        };

        const scheduleDisconnect = () => {
            if (!socketRef.current || disconnectTimer !== undefined) return;
            disconnectTimer = setTimeout(disconnect, OFFSCREEN_DISCONNECT_DELAY);
        };

        const scheduleReconnect = () => {
            if (disposed || !isNearViewport || document.visibilityState === 'hidden' || reconnectTimer !== undefined) {
                return;
            }

            const delay = reconnectDelay;
            reconnectDelay = Math.min(reconnectDelay * 2, TOKEN_RETRY_MAX_DELAY);
            reconnectTimer = setTimeout(() => {
                reconnectTimer = undefined;
                connect();
            }, delay);
        };

        const connect = () => {
            if (disposed || document.visibilityState === 'hidden' || socketRef.current) {
                return;
            }

            cancelReconnect();

            const socket = new Websocket();
            socketRef.current = socket;
            let updatingToken = false;

            const isCurrent = () => !disposed && socketRef.current === socket;

            const updateToken = () => {
                if (!isCurrent() || updatingToken) {
                    return;
                }

                updatingToken = true;
                getWebsocketToken(server.uuid)
                    .then((data) => {
                        if (isCurrent()) socket.setToken(data.token, true);
                    })
                    .catch((error) => {
                        if (isCurrent()) console.error(error);
                    })
                    .finally(() => {
                        updatingToken = false;
                    });
            };

            socket.on('auth success', () => {
                reconnectDelay = TOKEN_RETRY_BASE_DELAY;
                socket.send(SocketRequest.SEND_STATS);
            });
            socket.on('token expiring', updateToken);
            socket.on('token expired', updateToken);
            socket.on('daemon error', (message) => console.warn('Got error message from daemon socket:', message));

            socket.on(SocketEvent.STATUS, (status: ServerPowerState) => {
                if (!isCurrent()) return;
                setStats((prev) => ({ ...(prev ?? EMPTY), status }));
            });

            socket.on(SocketEvent.STATS, (data: string) => {
                if (!isCurrent()) return;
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
                .then((data) => {
                    if (isCurrent()) socket.setToken(data.token).connect(data.socket);
                })
                .catch((error) => {
                    if (!isCurrent()) return;
                    console.error(error);
                    disconnect();
                    scheduleReconnect();
                });
        };

        const onVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                cancelReconnect();
                scheduleDisconnect();
            } else if (isNearViewport) {
                cancelDisconnect();
                connect();
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);

        let observer: IntersectionObserver | undefined;
        if ('IntersectionObserver' in window) {
            observer = new IntersectionObserver(
                (entries) => {
                    isNearViewport = entries.some((entry) => entry.isIntersecting);
                    if (isNearViewport && document.visibilityState !== 'hidden') {
                        cancelDisconnect();
                        connect();
                    } else {
                        cancelReconnect();
                        scheduleDisconnect();
                    }
                },
                { rootMargin: '200px 0px' },
            );
            observer.observe(el);
        } else {
            // Older embedded browsers: preserve live stats rather than failing
            // the dashboard because the visibility optimization is unavailable.
            isNearViewport = true;
            connect();
        }

        return () => {
            disposed = true;
            observer?.disconnect();
            document.removeEventListener('visibilitychange', onVisibilityChange);
            disconnect();
        };
    }, [server.uuid, canConnect]);

    return { stats, containerRef };
}

export default useServerStatsSocket;

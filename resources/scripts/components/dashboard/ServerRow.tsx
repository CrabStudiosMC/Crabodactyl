// Modified by Crabodactyl.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import RingGauge from '@/components/elements/RingGauge';
import UptimeDuration from '@/components/server/UptimeDuration';

import { bytesToString, ip, mbToBytes } from '@/lib/formatters';
import { gaugeColor, gaugeRatio } from '@/lib/gauge';

import { Server } from '@/api/server/getServer';
import getServerResourceUsage, { ServerPowerState, ServerStats } from '@/api/server/getServerResourceUsage';

// === Status presentation =================================================

type ServerStatusKey = ServerPowerState | 'suspended' | 'unknown';

// Just the dot styling — no chip / label. Hover the dot to read the status.
const STATUS_DOT: Record<ServerStatusKey, { label: string; dotClass: string; pulse: boolean }> = {
    running: { label: 'Running', dotClass: 'bg-green-400 shadow-[0_0_8px_rgba(67,199,96,0.7)]', pulse: false },
    starting: { label: 'Starting', dotClass: 'bg-yellow-400 shadow-[0_0_8px_rgba(234,179,8,0.7)]', pulse: true },
    stopping: { label: 'Stopping', dotClass: 'bg-yellow-400 shadow-[0_0_8px_rgba(234,179,8,0.7)]', pulse: true },
    offline: { label: 'Offline', dotClass: 'bg-red-400 shadow-[0_0_8px_rgba(199,67,67,0.7)]', pulse: false },
    installing: { label: 'Installing', dotClass: 'bg-blue-400 shadow-[0_0_8px_rgba(67,129,199,0.7)]', pulse: true },
    suspended: { label: 'Suspended', dotClass: 'bg-red-400 shadow-[0_0_8px_rgba(199,67,67,0.7)]', pulse: false },
    unknown: { label: 'Unknown', dotClass: 'bg-zinc-500', pulse: false },
};

const StatusDot = ({ status }: { status: ServerStatusKey }) => {
    const meta = STATUS_DOT[status] ?? STATUS_DOT.unknown;
    return (
        <span
            title={meta.label}
            aria-label={meta.label}
            className={`shrink-0 w-2.5 h-2.5 rounded-full ${meta.dotClass} ${meta.pulse ? 'animate-pulse' : ''}`}
        />
    );
};

// === Stats =================================================================

const UsageBar = ({ value, max }: { value: number; max: number }) => {
    if (!max || max <= 0) {
        return <span className='block h-1 rounded-full bg-[#ffffff08]' />;
    }
    const ratio = gaugeRatio(value, max);
    return (
        <span className='block h-1 rounded-full bg-[#ffffff10] overflow-hidden'>
            <span
                className='block h-full rounded-full transition-all duration-500 ease-out'
                style={{ width: `${Math.round(ratio * 100)}%`, background: gaugeColor(ratio) }}
            />
        </span>
    );
};

const Stat = ({
    label,
    value,
    bar,
    alarm,
}: {
    label: string;
    value: React.ReactNode;
    bar?: React.ReactNode;
    alarm?: boolean;
}) => (
    <div className='flex flex-col gap-1.5 min-w-[160px]'>
        <span className='text-[10px] uppercase tracking-wider font-semibold text-zinc-500'>{label}</span>
        <span className={`text-sm font-semibold tabular-nums ${alarm ? 'text-red-300' : 'text-zinc-100'}`}>{value}</span>
        {bar}
    </div>
);

const StatSkeleton = ({ label }: { label: string }) => (
    <div className='flex flex-col gap-1.5 min-w-[160px]'>
        <span className='text-[10px] uppercase tracking-wider font-semibold text-zinc-600'>{label}</span>
        <span className='inline-block h-3.5 w-14 rounded bg-[#ffffff0a] animate-pulse' />
        <span className='block h-1 rounded-full bg-[#ffffff08]' />
    </div>
);

const RingSkeleton = () => (
    <div className='flex flex-col items-center gap-1.5'>
        <span className='h-[40px] w-[40px] rounded-full border-[5px] border-[#ffffff10] animate-pulse' />
        <span className='inline-block h-2 w-8 rounded bg-[#ffffff0a] animate-pulse' />
    </div>
);

// === Main row ==============================================================

const isAlarm = (current: number, max: number): boolean => max > 0 && current / max >= 0.9;
type Timer = ReturnType<typeof setInterval>;

const ServerRow = ({ server, className }: { server: Server; className?: string }) => {
    const interval = useRef<Timer>(null) as React.MutableRefObject<Timer>;
    const [isSuspended, setIsSuspended] = useState(server.status === 'suspended');
    const [isInstalling, setIsInstalling] = useState(server.status === 'installing');
    const [stats, setStats] = useState<ServerStats | null>(null);

    const getStats = () =>
        getServerResourceUsage(server.uuid)
            .then((data) => setStats(data))
            .catch((error) => console.error(error));

    useEffect(() => {
        setIsSuspended(stats?.isSuspended || server.status === 'suspended');
    }, [stats?.isSuspended, server.status]);

    useEffect(() => {
        setIsInstalling(stats?.isInstalling || server.status === 'installing');
    }, [stats?.isInstalling, server.status]);

    useEffect(() => {
        if (isSuspended) return;
        getStats().then(() => {
            interval.current = setInterval(() => getStats(), 30000);
        });
        return () => {
            if (interval.current) clearInterval(interval.current);
        };
    }, [isSuspended]);

    const memoryLimitBytes = mbToBytes(server.limits.memory);
    const diskLimitBytes = mbToBytes(server.limits.disk);

    const alarms = {
        cpu: !!(stats && server.limits.cpu > 0 && stats.cpuUsagePercent >= server.limits.cpu * 0.9),
        memory: !!(stats && isAlarm(stats.memoryUsageInBytes, memoryLimitBytes)),
        disk: !!(stats && isAlarm(stats.diskUsageInBytes, diskLimitBytes)),
    };

    // Choose the status to display in the pill. Server-level flags (suspended,
    // transferring, restoring) override the daemon stats; otherwise use the
    // live status from stats; fall back to unknown while loading.
    const displayStatus: ServerStatusKey = isSuspended
        ? 'suspended'
        : server.isTransferring
          ? 'unknown'
          : server.status === 'restoring_backup'
            ? 'unknown'
            : isInstalling
              ? 'installing'
              : stats?.status ?? 'unknown';

    const isRunning = stats?.status === 'running';
    const primary = server.allocations.find((alloc) => alloc.isDefault);
    const address = primary ? `${primary.alias || ip(primary.ip)}:${primary.port}` : 'No allocation';

    return (
        <Link
            to={`/server/${server.id}`}
            className={`${className ?? ''} group block bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm hover:border-[#ffffff25] hover:from-[#ffffff0c] transition-all duration-150 no-underline`}
        >
            <div className='flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-5 px-5 py-3'>
                {/* Identity */}
                <div className='flex-1 min-w-0'>
                    <div className='flex items-center gap-2.5 min-w-0'>
                        <StatusDot status={displayStatus} />
                        <p className='text-base font-semibold text-zinc-100 truncate'>{server.name}</p>
                    </div>
                    <p className='text-xs text-zinc-500 mt-1.5 truncate'>
                        <span className='font-mono'>{address}</span>
                        {isRunning && stats && stats.uptime > 0 && (
                            <>
                                <span className='mx-2 text-zinc-700'>·</span>
                                <span>
                                    up <UptimeDuration uptime={stats.uptime} />
                                </span>
                            </>
                        )}
                    </p>
                </div>

                {/* Stats */}
                <div className='shrink-0'>
                    {isSuspended ? (
                        <p className='text-sm text-red-300'>
                            {server.status === 'suspended' ? 'This server is suspended.' : 'Connection error.'}
                        </p>
                    ) : isInstalling || server.isTransferring || server.status === 'restoring_backup' ? (
                        <p className='text-sm text-zinc-400'>
                            {server.isTransferring
                                ? 'Transferring to another node…'
                                : server.status === 'installing'
                                  ? 'Installation in progress…'
                                  : server.status === 'restoring_backup'
                                    ? 'Restoring backup…'
                                    : 'Unavailable'}
                        </p>
                    ) : !stats ? (
                        <>
                            <div className='hidden sm:grid grid-cols-3 sm:gap-8'>
                                <StatSkeleton label='CPU' />
                                <StatSkeleton label='RAM' />
                                <StatSkeleton label='Disk' />
                            </div>
                            <div className='grid grid-cols-3 gap-2 sm:hidden'>
                                <RingSkeleton />
                                <RingSkeleton />
                                <RingSkeleton />
                            </div>
                        </>
                    ) : (
                        <>
                            <div className='hidden sm:grid grid-cols-3 sm:gap-8'>
                                <Stat
                                    label='CPU'
                                    value={`${stats.cpuUsagePercent.toFixed(1)}%`}
                                    bar={
                                        server.limits.cpu > 0 ? (
                                            <UsageBar value={stats.cpuUsagePercent} max={server.limits.cpu} />
                                        ) : (
                                            <span className='block h-1 rounded-full bg-[#ffffff08]' />
                                        )
                                    }
                                    alarm={alarms.cpu}
                                />
                                <Stat
                                    label='RAM'
                                    value={
                                        memoryLimitBytes > 0 ? (
                                            <>
                                                {bytesToString(stats.memoryUsageInBytes, 0)}
                                                <span className='text-zinc-500 font-normal ml-1'>
                                                    / {bytesToString(memoryLimitBytes, 0)}
                                                </span>
                                            </>
                                        ) : (
                                            bytesToString(stats.memoryUsageInBytes, 0)
                                        )
                                    }
                                    bar={<UsageBar value={stats.memoryUsageInBytes} max={memoryLimitBytes} />}
                                    alarm={alarms.memory}
                                />
                                <Stat
                                    label='Disk'
                                    value={
                                        diskLimitBytes > 0 ? (
                                            <>
                                                {bytesToString(stats.diskUsageInBytes, 0)}
                                                <span className='text-zinc-500 font-normal ml-1'>
                                                    / {bytesToString(diskLimitBytes, 0)}
                                                </span>
                                            </>
                                        ) : (
                                            bytesToString(stats.diskUsageInBytes, 0)
                                        )
                                    }
                                    bar={<UsageBar value={stats.diskUsageInBytes} max={diskLimitBytes} />}
                                    alarm={alarms.disk}
                                />
                            </div>
                            <div className='grid grid-cols-3 gap-2 sm:hidden'>
                                <RingGauge
                                    label='CPU'
                                    value={stats.cpuUsagePercent}
                                    max={server.limits.cpu > 0 ? server.limits.cpu : 100}
                                    displayPercent={Math.round(stats.cpuUsagePercent)}
                                    alarm={alarms.cpu}
                                />
                                <RingGauge
                                    label='RAM'
                                    value={stats.memoryUsageInBytes}
                                    max={memoryLimitBytes}
                                    alarm={alarms.memory}
                                />
                                <RingGauge
                                    label='DISK'
                                    value={stats.diskUsageInBytes}
                                    max={diskLimitBytes}
                                    alarm={alarms.disk}
                                />
                            </div>
                        </>
                    )}
                </div>
            </div>
        </Link>
    );
};

export default ServerRow;

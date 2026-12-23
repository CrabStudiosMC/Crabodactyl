import { Input } from '@/components/elements/TextInput';

const fields = {
    cache: {
        name: 'Cache',
        hint: 'Stores frequently used data for faster access.',
        options: ['file', 'redis'],
    },
    queue: {
        name: 'Queue',
        hint: 'Runs background jobs such as backups and notifications.',
        options: ['database', 'redis', 'sync'],
    },
    session: {
        name: 'Sessions',
        hint: 'Keeps users signed in between visits.',
        options: ['file', 'database', 'redis', 'cookie'],
    },
} as const;

const labels: Record<string, string> = {
    file: 'Filesystem',
    database: 'Database',
    redis: 'Redis',
    sync: 'Synchronous',
    cookie: 'Cookie',
};

const keys = Object.keys(fields) as (keyof typeof fields)[];
export type Drivers = Record<keyof typeof fields, string>;
export type RedisConnection = { host: string; port: string; username: string; password: string };

export const usesRedis = (drivers: Drivers) => keys.some((key) => drivers[key] === 'redis');

export function serviceSummary(drivers: Drivers) {
    return keys.map((key) => fields[key].name + ' · ' + (labels[drivers[key]] ?? drivers[key])).join('   /   ');
}

interface Props {
    drivers: Drivers;
    onChange: (drivers: Drivers) => void;
    redis: RedisConnection;
    onRedisChange: (connection: RedisConnection) => void;
    existingRedis: boolean;
    managed: boolean;
}

export default function AdvancedStep({ drivers, onChange, redis, onRedisChange, existingRedis, managed }: Props) {
    return (
        <>
            <p className='text-sm leading-6 text-zinc-400'>
                {managed
                    ? 'These settings are managed through environment variables.'
                    : 'The defaults work for most panels. Choose Redis if you already run a Redis server.'}
            </p>
            <div className='divide-y divide-white/10 border-y border-white/10'>
                {keys.map((key) => {
                    const { name, hint, options } = fields[key];
                    return (
                        <label key={key} className='grid items-center gap-3 py-4 sm:grid-cols-[1fr_12rem] sm:gap-6'>
                            <span className='text-sm font-medium'>
                                {name}
                                <span className='mt-1 block text-[13px] leading-5 font-normal text-zinc-400'>
                                    {key === 'queue' && drivers.queue === 'sync'
                                        ? 'Jobs run during the request, which can slow down the panel.'
                                        : hint}
                                </span>
                            </span>
                            <select
                                aria-label={name}
                                disabled={managed}
                                className='h-11 w-full rounded-lg border border-white/10 bg-neutral-900 px-3 text-sm disabled:opacity-70'
                                value={drivers[key]}
                                onChange={(event) => onChange({ ...drivers, [key]: event.target.value })}
                            >
                                {!options.some((value) => value === drivers[key]) && (
                                    <option value={drivers[key]}>{drivers[key]}</option>
                                )}
                                {options.map((value) => (
                                    <option key={value} value={value}>
                                        {labels[value]}
                                    </option>
                                ))}
                            </select>
                        </label>
                    );
                })}
            </div>
            {usesRedis(drivers) &&
                (existingRedis ? (
                    <p className='text-sm text-zinc-400'>Using the Redis connection configured on this panel.</p>
                ) : (
                    <fieldset className='grid gap-4 text-sm font-medium sm:grid-cols-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-2 [&_input]:h-11 [&_input]:rounded-lg [&_input]:font-normal'>
                        <legend className='mb-3 text-base font-semibold'>Redis connection</legend>
                        <label>
                            Host
                            <Input
                                required
                                autoComplete='off'
                                value={redis.host}
                                onChange={(e) => onRedisChange({ ...redis, host: e.target.value })}
                            />
                        </label>
                        <label>
                            Port
                            <Input
                                required
                                type='number'
                                min={1}
                                max={65535}
                                value={redis.port}
                                onChange={(e) => onRedisChange({ ...redis, port: e.target.value })}
                            />
                        </label>
                        <label>
                            Username (optional)
                            <Input
                                autoComplete='off'
                                value={redis.username}
                                onChange={(e) => onRedisChange({ ...redis, username: e.target.value })}
                            />
                        </label>
                        <label>
                            Password (optional)
                            <Input
                                type='password'
                                autoComplete='new-password'
                                value={redis.password}
                                onChange={(e) => onRedisChange({ ...redis, password: e.target.value })}
                            />
                        </label>
                    </fieldset>
                ))}
        </>
    );
}

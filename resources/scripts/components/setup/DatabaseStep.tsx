import { CircleCheck } from '@gravity-ui/icons';
import { useState } from 'react';

import { Input } from '@/components/elements/TextInput';

const engines = { mysql: 'MySQL', mariadb: 'MariaDB', pgsql: 'PostgreSQL', sqlite: 'SQLite' };

export interface Database {
    configured: boolean;
    driver: keyof typeof engines;
    host: string;
    port: number;
    database: string;
    username: string;
}

export function databaseSummary(connection: Database) {
    const { driver, database, host, port } = connection;
    if (driver === 'sqlite') return 'SQLite · Local database file';

    return engines[driver] + ' · ' + database + ' on ' + host + ':' + port;
}

interface Props {
    connection: Database;
    tested?: Database['driver'];
    onChange: () => void;
}

export default function DatabaseStep({ connection, tested, onChange }: Props) {
    const [driver, setDriver] = useState(connection.driver);
    if (connection.configured) {
        return (
            <>
                <p className='text-sm leading-6 text-zinc-400'>
                    Your panel already has a database. Setup will keep this connection.
                </p>
                <div className='flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-4 text-sm'>
                    <CircleCheck className='size-5 shrink-0 text-emerald-400' aria-hidden />
                    <div className='min-w-0 wrap-anywhere'>
                        {databaseSummary(connection)}
                        {connection.username && driver !== 'sqlite' && (
                            <p className='mt-1 text-zinc-400'>Connected as {connection.username}</p>
                        )}
                    </div>
                </div>
            </>
        );
    }

    const defaults = driver === connection.driver && driver !== 'sqlite' ? connection : undefined;
    return (
        <div
            className='space-y-4 text-sm font-medium [&_label]:flex [&_label]:flex-col [&_label]:gap-2 [&_input]:h-11 [&_input]:rounded-lg [&_input]:font-normal'
            onChange={onChange}
        >
            <label>
                Database engine
                <select
                    name='driver'
                    className='h-11 w-full rounded-lg border border-white/10 bg-neutral-900 px-3 font-normal'
                    value={driver}
                    onChange={(event) => setDriver(event.target.value as Database['driver'])}
                >
                    <option value='sqlite'>SQLite</option>
                    <option value='mysql'>MySQL / MariaDB</option>
                    <option value='pgsql'>PostgreSQL</option>
                </select>
            </label>
            {driver === 'sqlite' ? (
                <p className='font-normal leading-6 text-zinc-400'>
                    Crabodactyl will create and manage a local SQLite file on this server. No database service is
                    needed.
                </p>
            ) : (
                <>
                    <p className='font-normal leading-6 text-zinc-400'>
                        Choose an empty database. The account must be able to create and update tables.
                    </p>
                    <div key={driver} className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                        <label>
                            Host
                            <Input
                                name='host'
                                required
                                defaultValue={defaults?.host || '127.0.0.1'}
                                autoComplete='off'
                            />
                        </label>
                        <label>
                            Port
                            <Input
                                name='port'
                                type='number'
                                required
                                min={1}
                                max={65535}
                                defaultValue={defaults?.port || (driver === 'pgsql' ? 5432 : 3306)}
                            />
                        </label>
                        <label className='sm:col-span-2'>
                            Database name
                            <Input
                                name='database'
                                required
                                defaultValue={defaults?.database || 'panel'}
                                autoComplete='off'
                            />
                        </label>
                        <label>
                            Database username
                            <Input
                                name='username'
                                required
                                defaultValue={defaults?.username || 'crabodactyl'}
                                autoComplete='off'
                            />
                        </label>
                        <label>
                            Database password
                            <Input name='password' type='password' autoComplete='off' />
                        </label>
                    </div>
                </>
            )}
            {tested && (
                <p role='status' className='flex items-center gap-2 text-emerald-400'>
                    <CircleCheck aria-hidden />{' '}
                    {driver === 'sqlite'
                        ? 'Ready to create the database file.'
                        : 'Connected to ' + engines[tested] + '.'}
                </p>
            )}
        </div>
    );
}

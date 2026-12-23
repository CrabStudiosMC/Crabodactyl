import loginBackground from '@/assets/images/login-bg.webp';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Copy, Pencil, Terminal } from '@gravity-ui/icons';
import { isAxiosError } from 'axios';
import { type FormEvent, useState } from 'react';

import CopyOnClick from '@/components/elements/CopyOnClick';
import Logo from '@/components/elements/PyroLogo';
import Spinner from '@/components/elements/Spinner';
import { Input } from '@/components/elements/TextInput';

import http, { httpErrorToHuman } from '@/api/http';
import importStarterEggs from '@/api/setup/importStarterEggs';

import AdvancedStep, { type Drivers, type RedisConnection, serviceSummary, usesRedis } from './AdvancedStep';
import DatabaseStep, { type Database, databaseSummary } from './DatabaseStep';
import EggPicker, { type Egg } from './EggPicker';

interface Settings {
    name: string;
    url: string;
    timezone: string;
    timezones: string[];
    environment_only: boolean;
    database: Database;
    advanced: Drivers;
}

const redisDefaults: RedisConnection = { host: '127.0.0.1', port: '6379', username: '', password: '' };
const accountFields = {
    name_first: '',
    name_last: '',
    username: '',
    email: '',
    password: '',
    password_confirmation: '',
};
const steps = ['Access', 'Database', 'Panel', 'Admin', 'Eggs', 'Advanced', 'Review'] as const;
type Step = (typeof steps)[number] | 'Done';

const titles: Record<Step, string> = {
    Access: 'Welcome to Crabodactyl',
    Database: 'Connect your database',
    Panel: 'Configure your panel',
    Admin: 'Create your admin account',
    Eggs: 'Choose starter eggs',
    Advanced: 'Advanced configuration',
    Review: 'Review your setup',
    Done: 'Your panel is ready',
};

const primary =
    'flex items-center justify-center gap-2 rounded-full bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-70';
const label = 'flex min-w-0 flex-col gap-2 text-sm font-medium';
const input = 'h-11 rounded-lg font-normal focus:border-white/30';
const subtitle = 'text-sm leading-6 text-zinc-400';

function SetupKey() {
    const [docker, setDocker] = useState(true);
    const command = docker ? 'docker compose exec panel php artisan p:setup:key' : 'php artisan p:setup:key';
    return (
        <>
            <p className={subtitle}>Run this command on your server, then enter the key below.</p>
            <div className='overflow-hidden rounded-xl border border-white/10 bg-black/30'>
                <div className='flex items-center justify-between border-b border-white/10 bg-white/5 px-3 py-2 text-xs'>
                    <span className='flex items-center gap-2 text-zinc-400'>
                        <Terminal /> Terminal
                    </span>
                    <div className='flex gap-1'>
                        {['Docker Compose', 'PHP'].map((name) => (
                            <button
                                type='button'
                                key={name}
                                aria-pressed={docker === (name === 'Docker Compose')}
                                onClick={() => setDocker(name === 'Docker Compose')}
                                className='rounded-md px-2 py-1.5 text-zinc-400 hover:text-white aria-pressed:bg-white/10 aria-pressed:text-white'
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                </div>
                <div className='flex items-center gap-2 px-4 py-3'>
                    <code className='flex-1 select-all text-[13px] leading-6 text-zinc-200'>{command}</code>
                    <CopyOnClick text={command} showInNotification={false}>
                        <button
                            type='button'
                            aria-label='Copy command'
                            className='rounded-md p-2 text-zinc-400 hover:bg-white/5 hover:text-white'
                        >
                            <Copy />
                        </button>
                    </CopyOnClick>
                </div>
            </div>
            <label className={label}>
                Setup key
                <Input
                    type='password'
                    name='key'
                    className={input}
                    autoComplete='one-time-code'
                    placeholder='Enter your 24-character key'
                    required
                />
            </label>
        </>
    );
}

export default function SetupWizard() {
    const [step, setStep] = useState<Step>('Access');
    const [settings, setSettings] = useState<Settings>();
    const [tested, setTested] = useState<Database['driver']>();
    const [account, setAccount] = useState(accountFields);
    const [drivers, setDrivers] = useState<Drivers>();
    const [redis, setRedis] = useState(redisDefaults);
    const [eggs, setEggs] = useState<Egg[]>([]);
    const [failed, setFailed] = useState<string[]>([]);
    const [progress, setProgress] = useState<number>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const index = steps.findIndex((name) => name === step);

    const services = drivers ?? settings?.advanced;
    const changed =
        drivers &&
        settings &&
        Object.keys(drivers).some((key) => drivers[key as keyof Drivers] !== settings.advanced[key as keyof Drivers]);
    const advanced =
        changed && settings && drivers
            ? { ...drivers, ...(usesRedis(drivers) && !usesRedis(settings.advanced) ? { redis } : {}) }
            : undefined;

    let action = 'Continue';
    let pending = 'Setting up…';
    if (step === 'Access') {
        action = 'Verify key';
        pending = 'Verifying…';
    } else if (step === 'Database' && !settings?.database.configured) {
        action = tested ? 'Set up database' : 'Test connection';
        pending = tested ? 'Setting up database…' : 'Testing connection…';
    } else if (step === 'Eggs' && !eggs.length) {
        action = 'Skip for now';
    } else if (step === 'Advanced') {
        if (advanced && usesRedis(advanced)) {
            action = 'Test Redis and continue';
            pending = 'Testing Redis…';
        } else if (!advanced && !settings?.environment_only) {
            action = 'Keep defaults';
        }
    }

    const go = (next: Step, message = '') => {
        setError(message);
        setStep(next);
    };

    const expire = () => {
        setTested(undefined);
        setAccount(accountFields);
        setRedis(redisDefaults);
        setDrivers(undefined);
        go('Access', 'Your setup session has expired. Verify your key again to continue.');
    };

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy) return;
        setError('');
        setBusy(true);
        try {
            if (step === 'Access') {
                const key = String(new FormData(event.currentTarget).get('key')).trim();
                const { data } = await http.post<Settings>('/setup/verify', { key });
                setSettings(data);
                go('Database');
            } else if (step === 'Database' && settings) {
                if (!settings.database.configured) {
                    // Keep credentials in this form only. SQLite has no connection fields.
                    const fields = Object.fromEntries(new FormData(event.currentTarget));
                    const connection =
                        fields.driver === 'sqlite' ? { driver: 'sqlite' } : { ...fields, port: Number(fields.port) };
                    if (!tested) {
                        const { data } = await http.post<{ ok: boolean; driver: Database['driver'] }>(
                            '/setup/database/test',
                            connection,
                        );
                        if (!data.ok) throw new Error('Could not verify the database connection.');
                        setTested(data.driver);
                        return;
                    }
                    const { data } = await http.post<Settings>('/setup/database', connection, { timeout: 120000 });
                    if (!data.database?.configured) throw new Error('Could not confirm database setup.');
                    setSettings(data);
                    setTested(undefined);
                }
                go('Panel');
            } else if (step === 'Panel' && settings) {
                if (!settings.environment_only && !/^https?:\/\/[^/?#@\s]+\/?$/i.test(settings.url)) {
                    return setError('Enter the panel URL starting with http:// or https://, without a path.');
                }
                go('Admin');
            } else if (step === 'Admin') {
                if (account.password !== account.password_confirmation) return setError('The passwords do not match.');
                go('Eggs');
            } else if (step === 'Eggs') {
                go('Advanced');
            } else if (step === 'Advanced') {
                if (advanced) await http.post('/setup/advanced/test', { advanced });
                go('Review');
            } else if (step === 'Review' && settings) {
                const { name, url, timezone } = settings;
                await http.post('/setup/install', { name, url, timezone, ...account, advanced });
                setRedis(redisDefaults);
                if (eggs.length) {
                    setProgress(0);
                    setFailed(await importStarterEggs(eggs, setProgress));
                }
                setAccount(accountFields);
                go('Done');
            }
        } catch (err) {
            const response = isAxiosError(err) ? err.response : undefined;
            if (response?.status === 419 || (response?.status === 403 && step !== 'Access')) {
                expire();
                return;
            }
            const field = response?.data?.errors?.[0]?.meta?.source_field;
            const message = httpErrorToHuman(err);
            if (step === 'Database') {
                setTested(undefined);
                setError(message);
            } else if (field?.startsWith('advanced')) go('Advanced', message);
            else if (field && Object.hasOwn(accountFields, field)) go('Admin', message);
            else if (['name', 'url', 'timezone'].includes(field)) go('Panel', message);
            else setError(message);
        } finally {
            setBusy(false);
        }
    };

    const field = (name: keyof typeof accountFields, text: string, type: string, autoComplete: string) => (
        <label className={label}>
            {text}
            <Input
                name={name}
                type={type}
                autoComplete={autoComplete}
                required={name !== 'name_last'}
                minLength={type === 'password' ? 8 : name === 'username' ? 3 : undefined}
                maxLength={type === 'password' ? 72 : 191}
                pattern={name === 'username' ? '[a-zA-Z0-9_][a-zA-Z0-9_.\\-]+[a-zA-Z0-9_]' : undefined}
                title={
                    name === 'username'
                        ? 'Use letters, numbers, underscores, dots or dashes. Start and end with a letter, number or underscore.'
                        : undefined
                }
                className={input}
                value={account[name]}
                onChange={(e) => setAccount({ ...account, [name]: e.target.value })}
            />
        </label>
    );

    const review = (section: 'Database' | 'Panel' | 'Admin' | 'Eggs' | 'Advanced', value: string, detail?: string) => (
        <div className='flex items-center gap-3 py-4 text-sm'>
            <div className='min-w-0 flex-1 wrap-anywhere'>
                <div className='mb-1 text-xs text-zinc-400'>{section}</div>
                <div className='font-medium'>{value}</div>
                {detail && <div className='mt-1 text-zinc-400'>{detail}</div>}
            </div>
            {section !== 'Database' && (
                <button
                    type='button'
                    className='rounded-lg p-2 text-zinc-400 hover:bg-white/5 hover:text-white'
                    aria-label={'Edit ' + section}
                    onClick={() => go(section)}
                >
                    <Pencil />
                </button>
            )}
        </div>
    );

    return (
        <main className='flex size-full gap-2'>
            <div className='flex w-full flex-col overflow-y-auto rounded-xl bg-radial-[at_50%_0%] from-[#141414] to-black lg:w-[60%] lg:max-w-4xl'>
                <div className='mx-auto my-auto w-full max-w-[44rem] px-4 py-8 sm:px-10'>
                    <Logo className='mb-8 flex items-center gap-3' />
                    {step !== 'Done' && (
                        <ol aria-label='Installation progress' className='my-8 flex gap-2'>
                            {steps.map((name, i) => (
                                <li
                                    key={name}
                                    aria-current={i === index ? 'step' : undefined}
                                    className='min-w-0 flex-1'
                                >
                                    <div
                                        className={
                                            'mb-2 h-0.5 rounded-full ' + (i <= index ? 'bg-brand' : 'bg-white/15')
                                        }
                                    />
                                    <span
                                        className={
                                            'flex items-center gap-1 text-xs font-medium max-sm:justify-center ' +
                                            (i === index ? 'text-white' : 'text-zinc-400')
                                        }
                                    >
                                        {i < index && (
                                            <Check aria-hidden className='hidden size-3 shrink-0 text-brand md:block' />
                                        )}
                                        <span className='sm:hidden' aria-hidden>
                                            {i + 1}
                                        </span>
                                        <span className='max-sm:sr-only'>{name}</span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                    <form
                        key={step}
                        onSubmit={submit}
                        className='motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200'
                    >
                        <fieldset disabled={busy} className='min-w-0 space-y-5'>
                            <h1 aria-live='polite' className='text-2xl font-bold tracking-tight sm:text-3xl'>
                                {titles[step]}
                            </h1>
                            {step === 'Access' && <SetupKey />}
                            {step === 'Database' && settings && (
                                <DatabaseStep
                                    connection={settings.database}
                                    tested={tested}
                                    onChange={() => {
                                        setTested(undefined);
                                        setError('');
                                    }}
                                />
                            )}
                            {step === 'Panel' && settings && (
                                <>
                                    {settings.environment_only && (
                                        <p className={subtitle}>Managed through environment variables.</p>
                                    )}
                                    <label className={label}>
                                        Panel name
                                        <Input
                                            className={input}
                                            value={settings.name}
                                            required
                                            maxLength={191}
                                            onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                                            disabled={settings.environment_only}
                                        />
                                    </label>
                                    <label className={label}>
                                        Panel URL
                                        <Input
                                            type='url'
                                            className={input}
                                            value={settings.url}
                                            required
                                            maxLength={2048}
                                            onChange={(e) => setSettings({ ...settings, url: e.target.value })}
                                            disabled={settings.environment_only}
                                        />
                                        <span className='text-xs font-normal text-zinc-400'>
                                            The address people will use to open your panel.
                                        </span>
                                    </label>
                                    <label className={label}>
                                        Time zone
                                        <select
                                            className='h-11 w-full rounded-lg border border-white/10 bg-neutral-900 px-3 font-normal'
                                            value={settings.timezone}
                                            onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                                            required
                                            disabled={settings.environment_only}
                                        >
                                            {settings.timezones.map((zone) => (
                                                <option key={zone}>{zone}</option>
                                            ))}
                                        </select>
                                    </label>
                                </>
                            )}
                            {step === 'Admin' && (
                                <>
                                    <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                                        {field('name_first', 'First name', 'text', 'given-name')}
                                        {field('name_last', 'Last name (optional)', 'text', 'family-name')}
                                        {field('email', 'Email address', 'email', 'email')}
                                        {field('username', 'Username', 'text', 'username')}
                                        {field('password', 'Password', 'password', 'new-password')}
                                        {field('password_confirmation', 'Confirm password', 'password', 'new-password')}
                                    </div>
                                    <p className='text-xs text-zinc-400'>Use 8–72 characters for your password.</p>
                                </>
                            )}
                            {step === 'Eggs' && (
                                <>
                                    <p className={subtitle}>
                                        Pick a pack or choose individual eggs. You can adjust your selection before
                                        installing.
                                    </p>
                                    <EggPicker selected={eggs} onChange={setEggs} onExpired={expire} />
                                </>
                            )}
                            {step === 'Advanced' && settings && services && (
                                <AdvancedStep
                                    drivers={services}
                                    onChange={(value) => {
                                        setDrivers(value);
                                        setError('');
                                        if (!usesRedis(value)) setRedis(redisDefaults);
                                    }}
                                    redis={redis}
                                    onRedisChange={setRedis}
                                    existingRedis={usesRedis(settings.advanced)}
                                    managed={settings.environment_only}
                                />
                            )}
                            {step === 'Review' && settings && services && (
                                <div className='divide-y divide-white/10 border-y border-white/10'>
                                    {review('Database', databaseSummary(settings.database))}
                                    {review('Panel', settings.name, settings.url + ' · ' + settings.timezone)}
                                    {review('Admin', account.username, account.email)}
                                    {review(
                                        'Eggs',
                                        eggs.map((egg) => egg.name).join(', ') || 'Add later in Nests',
                                        eggs.length
                                            ? 'Eggs can run installation scripts on your nodes. Only import eggs you trust.'
                                            : undefined,
                                    )}
                                    {review('Advanced', serviceSummary(services))}
                                </div>
                            )}
                            {step === 'Done' && (
                                <>
                                    <p className={subtitle}>
                                        You’re signed in as the first administrator. You can now connect a node and
                                        create your first server.
                                    </p>
                                    {!!failed.length && (
                                        <div role='alert' className='space-y-2 text-sm text-amber-200'>
                                            <p>Some eggs couldn’t be imported. Retry them in Nests.</p>
                                            <ul className='list-disc space-y-1 pl-5'>
                                                {failed.map((message) => (
                                                    <li key={message}>{message}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                    <a className={primary} href='/admin'>
                                        Open admin panel <ArrowRight />
                                    </a>
                                </>
                            )}
                            {error && (
                                <p role='alert' className='text-sm leading-6 text-red-300'>
                                    {error}
                                </p>
                            )}
                            {step !== 'Done' && (
                                <div className='flex items-center justify-between gap-3 pt-2'>
                                    {index > 1 && (
                                        <button
                                            type='button'
                                            onClick={() => go(steps[index - 1]!)}
                                            className='flex items-center gap-2 rounded-full px-3 py-3 text-sm text-zinc-300 hover:bg-white/5'
                                        >
                                            <ArrowLeft /> Back
                                        </button>
                                    )}
                                    <button type='submit' className={primary + (index < 2 ? ' w-full' : '')}>
                                        {busy ? (
                                            <>
                                                <Spinner size='small' isWhite />
                                                {progress !== undefined
                                                    ? 'Importing eggs ' + progress + ' / ' + eggs.length
                                                    : pending}
                                            </>
                                        ) : step === 'Review' ? (
                                            <>
                                                Finish setup <CircleCheck />
                                            </>
                                        ) : (
                                            <>
                                                {action}
                                                <ArrowRight />
                                            </>
                                        )}
                                    </button>
                                </div>
                            )}
                        </fieldset>
                    </form>
                </div>
            </div>
            <img
                src={loginBackground}
                alt=''
                draggable={false}
                className='hidden h-full min-w-0 flex-1 rounded-xl object-cover lg:block'
            />
        </main>
    );
}

import bun from '@/assets/images/packs/bun.png';
import minecraft from '@/assets/images/packs/minecraft.png';
import rust from '@/assets/images/packs/rust.png';
import tf2 from '@/assets/images/packs/tf2.png';
import { Check, Magnifier, Minus } from '@gravity-ui/icons';
import { useState } from 'react';
import useSWR from 'swr';

import ModrinthLogo from '@/components/elements/ModrinthLogo';
import Spinner from '@/components/elements/Spinner';
import { Input } from '@/components/elements/TextInput';

import http from '@/api/http';

export interface Egg {
    id: string;
    category: string;
    name: string;
    description: string;
}

// Original artwork from the corresponding Pelican eggs, bundled for offline use.
const packs = [
    {
        name: 'Minecraft',
        icon: <img src={minecraft} className='size-9 object-contain' alt='' />,
        category: 'Minecraft',
        eggs: ['Paper', 'Vanilla Minecraft', 'Purpur', 'Velocity', 'Fabric', 'Forge Minecraft', 'NeoForge'],
    },
    {
        name: 'Minecraft modpacks',
        icon: <ModrinthLogo width={34} height={34} fill='#1bd96a' aria-hidden />,
        category: 'Minecraft',
        eggs: ['Modrinth Generic', 'CurseForge Generic', 'FTB Server'],
    },
    {
        name: 'Survival games',
        icon: <img src={rust} className='size-9 object-contain' alt='' />,
        category: 'Games Steamcmd',
        eggs: ['Rust', 'Valheim', 'Palworld', '7 Days To Die', 'Ark: Survival Evolved'],
    },
    {
        name: 'Source games',
        icon: <img src={tf2} className='size-9 object-contain' alt='' />,
        category: 'Games Steamcmd',
        eggs: ['Counter-Strike 2', 'Garrys Mod', 'Team Fortress 2', 'Counter-Strike: Source'],
    },
    {
        name: 'Development',
        icon: <img src={bun} className='size-9 object-contain' alt='' />,
        category: 'Generic',
        eggs: ['Bun', 'Node.js generic', 'Python generic', 'Java generic', 'Rust generic', 'golang generic'],
    },
];

interface Props {
    selected: Egg[];
    onChange: (eggs: Egg[]) => void;
    onExpired: () => void;
}

export default function EggPicker({ selected, onChange, onExpired }: Props) {
    const [tab, setTab] = useState('Packs');
    const [category, setCategory] = useState('');
    const [query, setQuery] = useState('');
    const {
        data: entries = [],
        error,
        isLoading,
        mutate,
    } = useSWR('/setup/catalogue', async (url) => (await http.get<{ entries: Egg[] }>(url)).data.entries, {
        revalidateOnFocus: false,
        shouldRetryOnError: false,
        onError: (error) => {
            if ([403, 419].includes(error.response?.status)) onExpired();
        },
    });

    const categories = Array.from(new Set(entries.map((entry) => entry.category))).sort();
    const selectedIds = new Set(selected.map((egg) => egg.id));
    const search = query.trim().toLowerCase();
    const results =
        tab === 'Selected'
            ? selected
            : entries.filter(
                  (entry) => (!category || category === entry.category) && entry.name.toLowerCase().includes(search),
              );

    return (
        <div className='space-y-3'>
            <div className='flex rounded-xl border border-white/10 bg-white/[0.03] p-1'>
                {['Packs', 'All eggs', 'Selected'].map((name) => (
                    <button
                        type='button'
                        key={name}
                        aria-pressed={tab === name}
                        onClick={() => setTab(name)}
                        className='flex-1 rounded-lg py-2 text-xs font-medium text-zinc-400 hover:text-white aria-pressed:bg-white/10 aria-pressed:text-white'
                    >
                        {name}
                        {name === 'Selected' && ' (' + selected.length + ')'}
                    </button>
                ))}
            </div>
            {tab === 'All eggs' && (
                <div className='flex flex-col gap-2 sm:flex-row'>
                    <div className='relative flex-1'>
                        <Magnifier className='absolute left-3 top-3 size-4 text-zinc-400' aria-hidden />
                        <Input
                            className='h-10 rounded-lg pl-9'
                            type='search'
                            aria-label='Search eggs'
                            placeholder='Search eggs'
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') event.preventDefault();
                            }}
                        />
                    </div>
                    <select
                        aria-label='Category'
                        className='h-10 rounded-lg border border-white/10 bg-neutral-900 px-3 text-sm'
                        value={category}
                        onChange={(event) => setCategory(event.target.value)}
                    >
                        <option value=''>All categories</option>
                        {categories.map((name) => (
                            <option key={name}>{name}</option>
                        ))}
                    </select>
                </div>
            )}
            <div
                key={tab}
                className={
                    'space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.025] p-1 ' +
                    (tab === 'Packs' && !isLoading && !error
                        ? 'max-h-[clamp(14rem,40vh,26rem)]'
                        : 'h-[clamp(14rem,40vh,26rem)]')
                }
            >
                {isLoading || error || !results.length ? (
                    <div className='flex h-full flex-col items-center justify-center gap-3 px-5 text-center text-sm text-zinc-400'>
                        {isLoading ? (
                            <Spinner />
                        ) : error ? (
                            <>
                                <p>Couldn’t load the catalogue. You can still add eggs later in Nests.</p>
                                <button
                                    type='button'
                                    className='text-white underline underline-offset-4'
                                    onClick={() => mutate()}
                                >
                                    Try again
                                </button>
                            </>
                        ) : tab === 'Selected' ? (
                            'Choose a pack or browse all eggs to get started.'
                        ) : (
                            'No eggs found. Try another name or category.'
                        )}
                    </div>
                ) : tab === 'Packs' ? (
                    packs.map(({ name, icon, category, eggs }) => {
                        const members = eggs
                            .map((name) => entries.find((egg) => egg.category === category && egg.name === name))
                            .filter((egg) => egg !== undefined);
                        if (!members.length) return null;

                        const missing = members.filter((egg) => !selectedIds.has(egg.id));
                        const complete = !missing.length;
                        const partial = !complete && missing.length < members.length;
                        return (
                            <button
                                key={name}
                                type='button'
                                aria-pressed={partial ? 'mixed' : complete}
                                className='flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5 aria-pressed:bg-white/5'
                                onClick={() =>
                                    onChange(
                                        complete
                                            ? selected.filter((egg) => !members.some((member) => member.id === egg.id))
                                            : [...selected, ...missing],
                                    )
                                }
                            >
                                <span className='grid size-9 shrink-0 place-items-center'>{icon}</span>
                                <span className='flex-1 text-sm font-medium'>
                                    {name}
                                    <span className='mt-1 block text-xs font-normal leading-5 text-zinc-400'>
                                        {members.map((egg) => egg.name).join(', ')}
                                    </span>
                                </span>
                                <span
                                    className={
                                        'grid size-5 shrink-0 place-items-center rounded-md border ' +
                                        (complete ? 'border-brand bg-brand' : 'border-white/20')
                                    }
                                >
                                    {complete ? <Check aria-hidden /> : partial && <Minus aria-hidden />}
                                </span>
                            </button>
                        );
                    })
                ) : (
                    results.map((egg) => (
                        <label
                            key={egg.id}
                            className='flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-white/5 has-checked:bg-white/5'
                        >
                            <input
                                type='checkbox'
                                className='mt-0.5 size-4 shrink-0 cursor-pointer accent-brand'
                                checked={selectedIds.has(egg.id)}
                                onChange={(event) =>
                                    onChange(
                                        event.target.checked
                                            ? [...selected, egg]
                                            : selected.filter((item) => item.id !== egg.id),
                                    )
                                }
                            />
                            <span className='min-w-0 wrap-anywhere text-sm font-medium'>
                                {egg.name}{' '}
                                <span className='ml-1 text-xs font-normal text-zinc-400'>{egg.category}</span>
                                <span
                                    className='mt-1 line-clamp-2 text-xs font-normal leading-5 text-zinc-400'
                                    title={egg.description}
                                >
                                    {egg.description}
                                </span>
                            </span>
                        </label>
                    ))
                )}
            </div>
            <div className='flex items-center justify-between text-xs text-zinc-400'>
                <span role='status'>{selected.length} selected</span>
                {!!selected.length && (
                    <button type='button' onClick={() => onChange([])} className='hover:text-white'>
                        Clear selection
                    </button>
                )}
            </div>
        </div>
    );
}

// Modified by Crabodactyl.
import { Actions, useStoreActions } from 'easy-peasy';
import { useEffect, useRef, useState } from 'react';

import SaveIndicator, { SAVED_INDICATOR_DURATION, SaveState } from '@/components/elements/SaveIndicator';

import { httpErrorToHuman } from '@/api/http';
import renameServer from '@/api/server/renameServer';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

const SAVE_DEBOUNCE_MS = 800;

const RenameServerBox = () => {
    const server = ServerContext.useStoreState((state) => state.server.data!);
    const setServer = ServerContext.useStoreActions((actions) => actions.server.setServer);
    const { addError, clearFlashes } = useStoreActions((actions: Actions<ApplicationStore>) => actions.flashes);

    const [name, setName] = useState(server.name);
    const [description, setDescription] = useState(server.description ?? '');
    const [state, setState] = useState<SaveState>('idle');
    const lastSavedRef = useRef({ name: server.name, description: server.description ?? '' });
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Auto-save debounced. We compare against the last persisted snapshot
    // rather than the prop so toggling back to the saved value cancels the
    // pending write — no need to round-trip a no-op.
    useEffect(() => {
        const lastSaved = lastSavedRef.current;
        const trimmedName = name.trim();
        if (trimmedName.length === 0) return;
        if (trimmedName === lastSaved.name && description === lastSaved.description) return;

        setState('dirty');
        if (timerRef.current) clearTimeout(timerRef.current);
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);

        timerRef.current = setTimeout(() => {
            setState('saving');
            clearFlashes('settings');
            renameServer(server.uuid, trimmedName, description)
                .then(() => {
                    setServer({ ...server, name: trimmedName, description });
                    lastSavedRef.current = { name: trimmedName, description };
                    setState('saved');
                    savedTimerRef.current = setTimeout(() => setState('idle'), SAVED_INDICATOR_DURATION);
                })
                .catch((error) => {
                    console.error(error);
                    addError({ key: 'settings', message: httpErrorToHuman(error) });
                    setState('error');
                });
        }, SAVE_DEBOUNCE_MS);

        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, [name, description, server.uuid]);

    return (
        <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
            <div className='flex items-center justify-between gap-3 px-5 py-3 min-h-[52px] border-b border-[#ffffff08]'>
                <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Server Details</h3>
                <SaveIndicator state={state} />
            </div>
            <div className='px-5 py-5 flex flex-col gap-4'>
                <div className='flex flex-col gap-1.5'>
                    <label
                        htmlFor='server-name'
                        className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'
                    >
                        Server Name
                    </label>
                    <input
                        id='server-name'
                        type='text'
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className='px-3 py-2 rounded-lg bg-[#ffffff0a] border border-[#ffffff14] text-sm text-zinc-100 focus:border-brand focus:outline-none'
                    />
                </div>
                <div className='flex flex-col gap-1.5'>
                    <label
                        htmlFor='server-description'
                        className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'
                    >
                        Description
                    </label>
                    <input
                        id='server-description'
                        type='text'
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder='Optional'
                        className='px-3 py-2 rounded-lg bg-[#ffffff0a] border border-[#ffffff14] text-sm text-zinc-100 placeholder-zinc-500 focus:border-brand focus:outline-none'
                    />
                </div>
            </div>
        </div>
    );
};

export default RenameServerBox;

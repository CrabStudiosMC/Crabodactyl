// Modified by Crabodactyl.
import { Actions, useStoreActions } from 'easy-peasy';
import { useEffect, useRef, useState } from 'react';

import { httpErrorToHuman } from '@/api/http';
import renameServer from '@/api/server/renameServer';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 800;

const SaveIndicator = ({ state }: { state: SaveState }) => {
    if (state === 'idle') return null;

    if (state === 'saved') {
        return <span className='text-xs text-green-300'>Saved</span>;
    }

    if (state === 'error') {
        return <span className='text-xs text-red-300'>Save failed</span>;
    }

    // dirty | saving — render the same content for both so the transition
    // from debounce to in-flight doesn't cause a layout shift. The actual
    // request can complete in <50ms; without showing the spinner during
    // the debounce window too, it never gets a chance to render.
    return (
        <span className='inline-flex items-center gap-2 text-xs text-zinc-400'>
            <span
                aria-hidden
                className='w-3 h-3 rounded-full border-2 border-zinc-500/40 border-t-zinc-200 animate-spin'
            />
            Saving…
        </span>
    );
};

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
                    savedTimerRef.current = setTimeout(() => setState('idle'), 1500);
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
                    <label htmlFor='server-name' className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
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
                    <label htmlFor='server-description' className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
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

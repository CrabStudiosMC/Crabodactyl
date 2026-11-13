import { Grip } from '@gravity-ui/icons';
import { Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { RefObject, useEffect, useRef, useState } from 'react';

import ServerRow from '@/components/dashboard/ServerRow';
import Spinner from '@/components/elements/Spinner';

import { httpErrorToHuman } from '@/api/http';
import { Server } from '@/api/server/getServer';
import { createServerOrderSaver, getServersForReordering } from '@/api/serverOrder';

interface Props {
    rootAdmin: boolean;
    onBusyChange: (busy: boolean) => void;
}

interface ItemProps {
    server: Server;
    listRef: RefObject<HTMLOListElement | null>;
    reducedMotion: boolean;
    onDragStart: () => void;
    onDragEnd: () => void;
    onMove: (direction: -1 | 1) => void;
}

const ServerOrderItem = ({ server, listRef, reducedMotion, onDragStart, onDragEnd, onMove }: ItemProps) => {
    const controls = useDragControls();

    return (
        <Reorder.Item
            value={server}
            layout='position'
            dragListener={false}
            dragControls={controls}
            dragConstraints={listRef}
            dragElastic={0}
            dragMomentum={false}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }}
            whileDrag={{
                scale: reducedMotion ? 1 : 1.01,
                boxShadow: '0 12px 32px #00000066',
            }}
            className='relative rounded-xl'
        >
            <button
                type='button'
                aria-label={`Reorder ${server.name}`}
                aria-describedby='server-order-instructions'
                title='Drag to reorder · ↑ ↓ to move'
                className='absolute left-2 top-1/2 flex h-10 w-8 -translate-y-1/2 touch-none select-none items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-[#ffffff08] hover:text-zinc-200 focus-visible:text-zinc-200 focus-visible:outline-2 focus-visible:outline-brand cursor-grab active:cursor-grabbing'
                onPointerDown={(event) => controls.start(event)}
                onKeyDown={(event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    onMove(event.key === 'ArrowUp' ? -1 : 1);
                    const grip = event.currentTarget;
                    requestAnimationFrame(() => grip.focus());
                }}
            >
                <Grip width={18} height={18} aria-hidden />
            </button>
            <ServerRow className='flex-row [&>div]:pl-12' server={server} navigable={false} />
        </Reorder.Item>
    );
};

const ServerOrderEditor = ({ rootAdmin, onBusyChange }: Props) => {
    const editorRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLOListElement>(null);
    const draftRef = useRef<Server[]>([]);
    const savedRef = useRef<Server[]>([]);
    const dragStartRef = useRef<Server[]>([]);
    const draggingRef = useRef(false);
    const deferredFailure = useRef<string | null>(null);
    const revision = useRef(0);
    const [saveOrder] = useState(createServerOrderSaver);
    const [draft, setDraft] = useState<Server[]>([]);
    const [loading, setLoading] = useState(true);
    const [dragging, setDragging] = useState(false);
    const [pending, setPending] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [announcement, setAnnouncement] = useState('');
    const reducedMotion = Boolean(useReducedMotion());

    useEffect(() => {
        editorRef.current?.focus();
        let cancelled = false;
        getServersForReordering(rootAdmin)
            .then((servers) => {
                if (cancelled) return;
                draftRef.current = savedRef.current = servers;
                setDraft(servers);
            })
            .catch((error) => {
                if (!cancelled) setError(httpErrorToHuman(error));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [rootAdmin]);

    useEffect(() => {
        onBusyChange(dragging || pending > 0);
    }, [dragging, pending, onBusyChange]);

    const updateDraft = (servers: Server[]) => {
        draftRef.current = servers;
        setDraft(servers);
    };

    const restoreSavedOrder = (message: string) => {
        updateDraft(savedRef.current);
        setError(`Could not save the order. Your previous order has been restored. ${message}`);
    };

    const persist = async (servers: Server[]) => {
        const currentRevision = ++revision.current;
        setPending((count) => count + 1);
        setError(null);
        try {
            await saveOrder(servers.map((server) => server.uuid));
            savedRef.current = servers;
            if (currentRevision === revision.current) setAnnouncement('Server order saved.');
        } catch (error) {
            if (currentRevision === revision.current) {
                const message = httpErrorToHuman(error);
                // Let an active drag finish before restoring a failed earlier move.
                if (draggingRef.current) deferredFailure.current = message;
                else restoreSavedOrder(message);
            }
        } finally {
            setPending((count) => count - 1);
        }
    };

    const moveServer = (server: Server, direction: -1 | 1) => {
        if (dragging) return;
        const next = [...draftRef.current];
        const source = next.indexOf(server);
        const target = source + direction;
        if (source < 0 || target < 0 || target >= next.length) return;
        next.splice(source, 1);
        next.splice(target, 0, server);
        updateDraft(next);
        setAnnouncement(`${server.name} moved to position ${target + 1} of ${next.length}.`);
        void persist(next);
    };

    return (
        <section ref={editorRef} tabIndex={-1} aria-label='Reorder servers' className='outline-none'>
            <p id='server-order-instructions' className='sr-only'>
                Drag a server&apos;s grip to reorder it, or focus the grip and use the up and down arrow keys. Changes
                save automatically.
            </p>
            {error && (
                <p role='alert' className='mb-4 text-sm text-red-300'>
                    {error}
                </p>
            )}
            {loading ? (
                <div className='flex justify-center py-12'>
                    <Spinner />
                </div>
            ) : (
                <Reorder.Group
                    ref={listRef}
                    as='ol'
                    axis='y'
                    values={draft}
                    onReorder={updateDraft}
                    aria-label='Server order'
                    className='flex flex-col gap-3'
                >
                    {draft.map((server) => (
                        <ServerOrderItem
                            key={server.uuid}
                            server={server}
                            listRef={listRef}
                            reducedMotion={reducedMotion}
                            onMove={(direction) => moveServer(server, direction)}
                            onDragStart={() => {
                                dragStartRef.current = draftRef.current;
                                draggingRef.current = true;
                                setDragging(true);
                            }}
                            onDragEnd={() => {
                                draggingRef.current = false;
                                setDragging(false);
                                const next = draftRef.current;
                                if (next.some((entry, index) => entry !== dragStartRef.current[index])) {
                                    setAnnouncement(
                                        `${server.name} moved to position ${next.indexOf(server) + 1} of ${next.length}.`,
                                    );
                                    void persist(next);
                                } else if (deferredFailure.current !== null) {
                                    restoreSavedOrder(deferredFailure.current);
                                }
                                deferredFailure.current = null;
                            }}
                        />
                    ))}
                </Reorder.Group>
            )}
            <p role='status' className='sr-only'>
                {announcement}
            </p>
        </section>
    );
};

export default ServerOrderEditor;

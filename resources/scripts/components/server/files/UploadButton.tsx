// Modified by Crabodactyl.
import { CloudArrowUpIn, Globe } from '@gravity-ui/icons';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import Modal, { ModalMask } from '@/components/elements/Modal';
import { Dialog } from '@/components/elements/dialog';
import FadeTransition from '@/components/elements/transitions/FadeTransition';

import { bytesToString } from '@/lib/formatters';
import executeUpload from '@/lib/uploadExecutor';
import type { UploadEntry } from '@/lib/uploads';
import {
    GUARDRAIL_MAX_BYTES,
    GUARDRAIL_MAX_FILES,
    collectFromClipboard,
    collectFromDataTransfer,
    collectFromFileList,
} from '@/lib/uploads';

import { httpErrorToHuman } from '@/api/http';
import getFileUploadUrl from '@/api/server/files/getFileUploadUrl';
import pullFileFromUrl from '@/api/server/files/pullFileFromUrl';

import { ServerContext } from '@/state/server';

import useEventListener from '@/plugins/useEventListener';
import useFileManagerSwr from '@/plugins/useFileManagerSwr';
import { useFlashKey } from '@/plugins/useFlash';

function isFileOrDirectory(event: DragEvent): boolean {
    if (!event.dataTransfer?.types) {
        return false;
    }

    return event.dataTransfer.types.some((value) => value.toLowerCase() === 'files');
}

/** A paste landing in a text field should paste normally, not trigger an upload. */
function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

interface PendingGesture {
    entries: UploadEntry[];
    emptyDirs: string[];
    totalBytes: number;
}

interface PasteConfirmation {
    entries: UploadEntry[];
    totalBytes: number;
}

const UploadButton = () => {
    const fileUploadInput = useRef<HTMLInputElement>(null);
    const [dropOverlayVisible, setDropOverlayVisible] = useState(false);
    const [modalVisible, setModalVisible] = useState(false);
    const [mode, setMode] = useState<'device' | 'url'>('device');
    const [pullUrl, setPullUrl] = useState('');
    const [pullFilename, setPullFilename] = useState('');
    const [pulling, setPulling] = useState(false);
    const [dropzoneActive, setDropzoneActive] = useState(false);
    const [pendingGesture, setPendingGesture] = useState<PendingGesture | null>(null);
    const [pasteConfirmation, setPasteConfirmation] = useState<PasteConfirmation | null>(null);
    const { mutate } = useFileManagerSwr();
    const { addError, clearAndAddHttpError } = useFlashKey('files');

    // Polling state for tracking URL-pull progress. We re-fetch the directory
    // on a loop so file sizes update live as the daemon writes more bytes.
    const pullPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pullPollUntilRef = useRef<number>(0);
    const pullPollSnapshotRef = useRef<string>('');
    const pullPollStableRef = useRef<number>(0);

    const startOrExtendPullPolling = () => {
        // Each pull extends the polling window by 60s so concurrent pulls keep
        // updating until the latest one settles. Stop early when the directory
        // contents stop changing across three consecutive polls.
        pullPollUntilRef.current = Math.max(pullPollUntilRef.current, Date.now() + 60_000);

        if (pullPollTimerRef.current !== null) {
            return;
        }

        const tick = async () => {
            if (Date.now() > pullPollUntilRef.current) {
                pullPollTimerRef.current = null;
                pullPollSnapshotRef.current = '';
                pullPollStableRef.current = 0;
                return;
            }

            try {
                const data = await mutate();
                const snapshot = JSON.stringify((data ?? []).map((f) => `${f.name}:${f.size}`));
                if (snapshot === pullPollSnapshotRef.current) {
                    pullPollStableRef.current += 1;
                    if (pullPollStableRef.current >= 3) {
                        pullPollTimerRef.current = null;
                        pullPollSnapshotRef.current = '';
                        pullPollStableRef.current = 0;
                        return;
                    }
                } else {
                    pullPollSnapshotRef.current = snapshot;
                    pullPollStableRef.current = 0;
                }
            } catch {
                // Swallow transient errors — we'll try again on the next tick.
            }

            pullPollTimerRef.current = setTimeout(tick, 1500);
        };

        pullPollTimerRef.current = setTimeout(tick, 1500);
    };

    useEffect(() => {
        return () => {
            if (pullPollTimerRef.current !== null) {
                clearTimeout(pullPollTimerRef.current);
                pullPollTimerRef.current = null;
            }
        };
    }, []);

    const name = ServerContext.useStoreState((state) => state.server.data!.name);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const directory = ServerContext.useStoreState((state) => state.files.directory);
    const { pushUploadOperation, patchUploadOperation, removeUploadOperation } = ServerContext.useStoreActions(
        (actions) => actions.files,
    );

    useEventListener(
        'dragenter',
        (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (isFileOrDirectory(e)) {
                return setDropOverlayVisible(true);
            }
        },
        { capture: true },
    );

    useEventListener('dragexit', () => setDropOverlayVisible(false), { capture: true });

    useEventListener('keydown', () => {
        if (dropOverlayVisible) setDropOverlayVisible(false);
    });

    // Ctrl/Cmd+V into the file manager uploads clipboard files/images. A paste's
    // clipboardData is a DataTransfer, so this reuses the drop pipeline. Pastes
    // landing in a text field (search, rename) fall through to normal behavior,
    // and a text/HTML-only clipboard is ignored.
    useEventListener('paste', (e: ClipboardEvent) => {
        if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) {
            return;
        }

        const transfer = e.clipboardData;
        if (!transfer) return;

        const hasFiles =
            transfer.files.length > 0 || Array.from(transfer.items ?? []).some((item) => item.kind === 'file');
        if (!hasFiles) return;

        e.preventDefault();

        const { entries } = collectFromClipboard(transfer);
        if (entries.length === 0) return;

        const totalBytes = entries.reduce((sum, entry) => sum + entry.file.size, 0);
        setPasteConfirmation({ entries, totalBytes });
    });

    // Reset the URL form whenever the modal is closed so a stale URL doesn't
    // linger between sessions.
    useEffect(() => {
        if (!modalVisible) {
            setPullUrl('');
            setPullFilename('');
            setMode('device');
        }
    }, [modalVisible]);

    const startUpload = (entries: UploadEntry[], emptyDirs: string[]) => {
        clearAndAddHttpError();
        void executeUpload({
            uuid,
            baseDir: directory,
            entries,
            emptyDirs,
            bridge: {
                push: pushUploadOperation,
                patch: (id, patch) => patchUploadOperation({ id, patch }),
                remove: removeUploadOperation,
            },
            refreshListing: () => mutate(),
        });
    };

    const submitUpload = async (entries: UploadEntry[], emptyDirs: string[] = []) => {
        if (entries.length === 0 && emptyDirs.length === 0) {
            toast.info('Nothing to upload — the selection was empty.');
            return;
        }

        if (entries.length > 0) {
            try {
                const { maxFileSize } = await getFileUploadUrl(uuid);
                const oversized = entries.find(({ file }) => file.size > maxFileSize);
                if (oversized) {
                    toast.error(
                        `${oversized.file.name} is larger than this server's ${bytesToString(maxFileSize)} upload limit.`,
                    );
                    return;
                }
            } catch (error) {
                clearAndAddHttpError(error);
                return;
            }
        }

        const totalBytes = entries.reduce((sum, entry) => sum + entry.file.size, 0);
        if (entries.length > GUARDRAIL_MAX_FILES || totalBytes > GUARDRAIL_MAX_BYTES) {
            setPendingGesture({ entries, emptyDirs, totalBytes });
            return;
        }

        startUpload(entries, emptyDirs);
    };

    const onDropGesture = (transfer: DataTransfer | null) => {
        if (!transfer) return;

        if (transfer.items.length > 0) {
            // collectFromDataTransfer snapshots the (live) item list before its
            // first await, so this call must stay synchronous in the handler.
            collectFromDataTransfer(transfer.items)
                .then(({ entries, emptyDirs }) => submitUpload(entries, emptyDirs))
                .catch(() => addError('Could not read the dropped files.', 'Error'));
        } else if (transfer.files.length > 0) {
            submitUpload(collectFromFileList(transfer.files));
        }
    };

    const onSubmitPull = (e: React.FormEvent) => {
        e.preventDefault();
        if (!pullUrl.trim()) return;
        setPulling(true);
        clearAndAddHttpError();
        pullFileFromUrl(uuid, {
            url: pullUrl.trim(),
            directory,
            filename: pullFilename.trim() || undefined,
            foreground: false,
        })
            .then(() => {
                toast.success('Download started — the file will appear shortly.');
                setModalVisible(false);
                // Kick off the polling loop so the file row's size ticks up as
                // the daemon writes more bytes.
                startOrExtendPullPolling();
            })
            .catch((error) => {
                toast.error(httpErrorToHuman(error));
                clearAndAddHttpError(error);
            })
            .finally(() => setPulling(false));
    };

    return (
        <>
            {/* Global drop overlay — visible whenever the user drags a file
                anywhere on the page. */}
            <FadeTransition show={dropOverlayVisible} duration='duration-75' key='upload_drop_mask' appear unmount>
                <ModalMask
                    className='flex'
                    onClick={() => setDropOverlayVisible(false)}
                    onDragOver={(e) => e.preventDefault()}
                    onDragLeave={() => setDropOverlayVisible(false)}
                    onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();

                        setDropOverlayVisible(false);
                        onDropGesture(e.dataTransfer);
                    }}
                >
                    <div className='w-full flex items-center justify-center pointer-events-none p-6'>
                        <div className='relative flex w-full max-w-md flex-col items-center gap-4 overflow-hidden rounded-2xl border border-brand/40 bg-[#121212]/90 px-6 py-10 text-center shadow-[0_22px_70px_-24px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/10 backdrop-blur-xl'>
                            <div className='absolute inset-3 rounded-xl border border-dashed border-brand/60 bg-brand/10' />
                            <div className='relative flex h-14 w-14 items-center justify-center rounded-full border border-brand/40 bg-brand/15 text-brand shadow-[0_0_34px_-12px_rgba(255,255,255,0.45)]'>
                                <CloudArrowUpIn width={26} height={26} fill='currentColor' />
                            </div>
                            <div className='relative w-full min-w-0 px-3'>
                                <h1 className='truncate text-lg font-semibold tracking-tight text-white'>
                                    Drop files to upload
                                </h1>
                                <p className='mt-1 truncate text-sm text-zinc-400'>to {name}</p>
                            </div>
                        </div>
                    </div>
                </ModalMask>
            </FadeTransition>

            {/* Hidden file input — triggered by the device tab in the modal. */}
            <input
                type='file'
                ref={fileUploadInput}
                className='hidden'
                multiple
                onChange={(e) => {
                    if (e.currentTarget.files?.length) {
                        submitUpload(collectFromFileList(e.currentTarget.files));
                        setModalVisible(false);
                    }
                    e.currentTarget.value = '';
                }}
            />

            {/* Guardrail for accidental huge gestures (e.g. a node_modules drop). */}
            <Dialog.Confirm
                open={pendingGesture !== null}
                onClose={() => setPendingGesture(null)}
                title='Large upload'
                confirm='Upload anyway'
                onConfirmed={() => {
                    if (pendingGesture) {
                        startUpload(pendingGesture.entries, pendingGesture.emptyDirs);
                    }
                    setPendingGesture(null);
                }}
            >
                This will upload {(pendingGesture?.entries.length ?? 0).toLocaleString()} files (
                {bytesToString(pendingGesture?.totalBytes ?? 0)}) to the server. Continue?
            </Dialog.Confirm>

            {/* Confirm a Ctrl/Cmd+V paste before it lands, in case it was accidental. */}
            <Dialog.Confirm
                open={pasteConfirmation !== null}
                onClose={() => setPasteConfirmation(null)}
                title='Paste upload'
                confirm='Upload'
                onConfirmed={() => {
                    if (pasteConfirmation) {
                        submitUpload(pasteConfirmation.entries);
                    }
                    setPasteConfirmation(null);
                }}
            >
                {pasteConfirmation?.entries.length === 1 ? (
                    <>
                        Upload <span className='font-semibold'>{pasteConfirmation.entries[0]!.file.name}</span> (
                        {bytesToString(pasteConfirmation.totalBytes)}) to <code>{directory || '/'}</code>?
                    </>
                ) : (
                    <>
                        Upload {(pasteConfirmation?.entries.length ?? 0).toLocaleString()} files (
                        {bytesToString(pasteConfirmation?.totalBytes ?? 0)}) to <code>{directory || '/'}</code>?
                    </>
                )}
            </Dialog.Confirm>

            {/* The actual modal with both options. */}
            <Modal
                visible={modalVisible}
                onDismissed={() => setModalVisible(false)}
                title='Add files'
                dismissable={!pulling}
            >
                <div className='w-full flex flex-col gap-4'>
                    {/* Mode switcher with a sliding bouncy indicator */}
                    <div className='relative flex p-1 bg-[#ffffff08] rounded-md'>
                        <span
                            aria-hidden
                            className='absolute top-1 bottom-1 rounded-md bg-[#ffffff15] pointer-events-none'
                            style={{
                                width: 'calc(50% - 4px)',
                                left: mode === 'device' ? '4px' : '50%',
                                transition: 'left 260ms cubic-bezier(0.34, 1.4, 0.64, 1)',
                            }}
                        />
                        <button
                            type='button'
                            onClick={() => setMode('device')}
                            className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
                                mode === 'device' ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                        >
                            <CloudArrowUpIn width={16} height={16} fill='currentColor' />
                            From device
                        </button>
                        <button
                            type='button'
                            onClick={() => setMode('url')}
                            className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
                                mode === 'url' ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                        >
                            <Globe width={16} height={16} fill='currentColor' />
                            From URL
                        </button>
                    </div>

                    {mode === 'device' ? (
                        <div className='flex flex-col gap-3 pt-1 pb-1 min-h-[220px]'>
                            <button
                                type='button'
                                onClick={() => fileUploadInput.current && fileUploadInput.current.click()}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDropzoneActive(true);
                                }}
                                onDragLeave={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDropzoneActive(false);
                                }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDropzoneActive(false);
                                    setDropOverlayVisible(false);
                                    onDropGesture(e.dataTransfer);
                                    setModalVisible(false);
                                }}
                                className={`group relative flex flex-col items-center justify-center gap-3 w-full px-6 py-10 rounded-lg border-2 border-dashed transition-colors cursor-pointer ${
                                    dropzoneActive
                                        ? 'border-brand bg-brand/10'
                                        : 'border-[#ffffff20] hover:border-[#ffffff35] bg-[#ffffff06] hover:bg-[#ffffff09]'
                                }`}
                            >
                                <div
                                    className={`flex items-center justify-center w-12 h-12 rounded-full transition-colors ${
                                        dropzoneActive
                                            ? 'bg-brand/20 text-brand'
                                            : 'bg-[#ffffff0d] text-zinc-300 group-hover:text-zinc-100'
                                    }`}
                                >
                                    <CloudArrowUpIn width={22} height={22} fill='currentColor' />
                                </div>
                                <div className='text-center'>
                                    <p className='text-sm font-semibold text-zinc-100'>
                                        {dropzoneActive ? 'Drop to upload' : 'Click to choose files'}
                                    </p>
                                    <p className='text-xs text-zinc-500 mt-1'>or drag files and folders here</p>
                                </div>
                            </button>
                        </div>
                    ) : (
                        <form className='flex flex-col gap-3 pt-1 min-h-[220px]' onSubmit={onSubmitPull}>
                            <label className='flex flex-col gap-1'>
                                <span className='text-xs uppercase tracking-wide text-zinc-400'>URL</span>
                                <input
                                    type='url'
                                    required
                                    value={pullUrl}
                                    onChange={(e) => setPullUrl(e.target.value)}
                                    placeholder='https://example.com/server.jar'
                                    className='px-3 py-2 rounded-md bg-[#ffffff0f] text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-[#ffffff15] transition-colors'
                                    autoFocus
                                />
                            </label>
                            <label className='flex flex-col gap-1'>
                                <span className='text-xs uppercase tracking-wide text-zinc-400'>
                                    Save as <span className='lowercase text-zinc-500'>(optional)</span>
                                </span>
                                <input
                                    type='text'
                                    value={pullFilename}
                                    onChange={(e) => setPullFilename(e.target.value)}
                                    placeholder='Defaults to the name from the URL'
                                    className='px-3 py-2 rounded-md bg-[#ffffff0f] text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-[#ffffff15] transition-colors'
                                />
                            </label>
                            <div className='flex justify-end mt-4 -mb-2'>
                                <ActionButton type='submit' variant='primary' disabled={pulling || !pullUrl.trim()}>
                                    {pulling ? 'Starting…' : 'Download'}
                                </ActionButton>
                            </div>
                        </form>
                    )}
                </div>
            </Modal>

            <ActionButton variant='primary' onClick={() => setModalVisible(true)}>
                Upload
            </ActionButton>
        </>
    );
};

export default UploadButton;

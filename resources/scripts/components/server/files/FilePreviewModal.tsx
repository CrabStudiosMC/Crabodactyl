import { joinServerPath } from '@/helpers';
import { ArrowDownToLine, ArrowUpRightFromSquare, Xmark } from '@gravity-ui/icons';
import { Dialog as HDialog } from '@headlessui/react';
import { AnimatePresence, type Variants, motion } from 'motion/react';
import { useEffect, useState } from 'react';

import Spinner from '@/components/elements/Spinner';
import MediaPlayer from '@/components/server/files/MediaPlayer';
import { FilePreviewType } from '@/components/server/files/previewType';

import { bytesToString } from '@/lib/formatters';

import getFileDownloadUrl from '@/api/server/files/getFileDownloadUrl';
import { FileObject } from '@/api/server/files/loadDirectory';

import { ServerContext } from '@/state/server';

const panelVariants: Variants = {
    open: { scale: 1, opacity: 1, transition: { type: 'spring', damping: 22, stiffness: 320, duration: 0.15 } },
    closed: { scale: 0.94, opacity: 0, transition: { ease: 'easeIn', duration: 0.12 } },
};

// Subtle checkerboard so transparent images stay legible against the dark panel.
const CHECKERBOARD = 'repeating-conic-gradient(#1b1b1f 0% 25%, #141417 0% 50%) 50% / 22px 22px';

const asInlineUrl = (url: string): string => `${url}${url.includes('?') ? '&' : '?'}inline=1`;

interface Props {
    file: FileObject;
    type: FilePreviewType;
    visible: boolean;
    onDismissed: () => void;
}

const FilePreviewModal = ({ file, type, visible, onDismissed }: Props) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [zoomed, setZoomed] = useState(false);

    useEffect(() => {
        if (!visible) return;

        let active = true;
        setUrl(null);
        setError(null);
        setZoomed(false);

        getFileDownloadUrl(uuid, joinServerPath(directory, file.name))
            .then((resolved) => {
                if (active) setUrl(resolved);
            })
            .catch(() => {
                if (active) setError('Unable to load this file for preview.');
            });

        return () => {
            active = false;
        };
    }, [visible, uuid, directory, file.name]);

    const openInNewTab = async () => {
        const tab = window.open('about:blank', '_blank');

        try {
            const freshUrl = await getFileDownloadUrl(uuid, joinServerPath(directory, file.name));
            if (tab) {
                tab.opener = null;
                tab.location.href = asInlineUrl(freshUrl);
            }
        } catch {
            tab?.close();
        }
    };

    const downloadFile = async () => {
        try {
            const freshUrl = await getFileDownloadUrl(uuid, joinServerPath(directory, file.name));
            const anchor = document.createElement('a');
            anchor.href = freshUrl;
            anchor.download = file.name;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
        } catch {
            // The preview remains open if a fresh download URL cannot be generated.
        }
    };

    const maxWidth = type === 'audio' ? 'max-w-lg' : type === 'image' ? 'max-w-6xl' : 'max-w-5xl';

    const renderBody = () => {
        if (error) {
            return <div className='px-6 py-16 text-center text-sm text-zinc-400'>{error}</div>;
        }

        if (!url) {
            return (
                <div className='flex items-center justify-center px-6 py-16'>
                    <Spinner />
                </div>
            );
        }

        const previewUrl = asInlineUrl(url);

        if (type === 'image') {
            return (
                <div
                    className='flex max-h-[80vh] items-center justify-center overflow-auto rounded-lg'
                    style={{ background: CHECKERBOARD }}
                >
                    <img
                        src={previewUrl}
                        alt={file.name}
                        onClick={() => setZoomed((z) => !z)}
                        className={
                            zoomed
                                ? 'max-h-none max-w-none cursor-zoom-out'
                                : 'max-h-[80vh] max-w-full cursor-zoom-in object-contain'
                        }
                    />
                </div>
            );
        }

        return <MediaPlayer key={previewUrl} src={previewUrl} type={type} />;
    };

    return (
        <AnimatePresence>
            {visible && (
                <HDialog static open={visible} onClose={onDismissed} as={motion.div} className='relative'>
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.15 }}
                        onClick={onDismissed}
                        style={{
                            background:
                                'radial-gradient(50% 50% at 50% 50%, rgba(0, 0, 0, 0.5) 0%, rgba(0, 0, 0, 0.95) 100%)',
                        }}
                        className='fixed inset-0 z-9997 backdrop-blur-xs'
                    />
                    <div className='fixed inset-0 z-9998 flex items-center justify-center overflow-y-auto p-4'>
                        <HDialog.Panel
                            as={motion.div}
                            initial='closed'
                            animate='open'
                            exit='closed'
                            variants={panelVariants}
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                            className={`w-full ${maxWidth} overflow-hidden rounded-2xl border border-white/10 bg-[#101013]/95 shadow-2xl backdrop-blur`}
                        >
                            <div className='flex items-center gap-3 border-b border-white/8 px-5 py-3'>
                                <div className='min-w-0 flex-1'>
                                    <p className='truncate text-sm font-semibold text-zinc-100' title={file.name}>
                                        {file.name}
                                    </p>
                                    <p className='text-xs text-zinc-500'>{bytesToString(file.size)}</p>
                                </div>
                                <button
                                    type='button'
                                    onClick={openInNewTab}
                                    aria-label='Open in new tab'
                                    title='Open in new tab'
                                    className={`flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white ${
                                        url ? 'cursor-pointer' : 'pointer-events-none opacity-40'
                                    }`}
                                >
                                    <ArrowUpRightFromSquare width={18} height={18} />
                                </button>
                                <button
                                    type='button'
                                    onClick={downloadFile}
                                    aria-label='Download'
                                    title='Download'
                                    className={`flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white ${
                                        url ? 'cursor-pointer' : 'pointer-events-none opacity-40'
                                    }`}
                                >
                                    <ArrowDownToLine width={18} height={18} />
                                </button>
                                <button
                                    type='button'
                                    onClick={onDismissed}
                                    aria-label='Close'
                                    className='flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer'
                                >
                                    <Xmark width={20} height={20} />
                                </button>
                            </div>
                            <div className='p-4'>{renderBody()}</div>
                        </HDialog.Panel>
                    </div>
                </HDialog>
            )}
        </AnimatePresence>
    );
};

export default FilePreviewModal;

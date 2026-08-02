// Modified by Crabodactyl.
import { useEffect, useState } from 'react';

import ActionButton from '@/components/elements/ActionButton';
import Spinner from '@/components/elements/Spinner';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import { Dialog } from '@/components/elements/dialog';
import FadeTransition from '@/components/elements/transitions/FadeTransition';
import RenameFileModal from '@/components/server/files/RenameFileModal';

import compressFiles from '@/api/server/files/compressFiles';
import deleteFiles from '@/api/server/files/deleteFiles';

import { ServerContext } from '@/state/server';

import useFileManagerSwr from '@/plugins/useFileManagerSwr';
import useFlash from '@/plugins/useFlash';

const MassActionsBar = () => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);

    const { mutate } = useFileManagerSwr();
    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const [loading, setLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState('');
    const [showConfirm, setShowConfirm] = useState(false);
    const [showMove, setShowMove] = useState(false);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    const selectedFiles = ServerContext.useStoreState((state) => state.files.selectedFiles);
    const setSelectedFiles = ServerContext.useStoreActions((actions) => actions.files.setSelectedFiles);

    useEffect(() => {
        if (!loading) setLoadingMessage('');
    }, [loading]);

    const onClickCompress = () => {
        setLoading(true);
        clearFlashes('files');
        setLoadingMessage('Archiving files...');

        compressFiles(uuid, directory, selectedFiles)
            .then(() => mutate())
            .then(() => setSelectedFiles([]))
            .catch((error) => clearAndAddHttpError({ key: 'files', error }))
            .then(() => setLoading(false));
    };

    const onClickConfirmDeletion = () => {
        setLoading(true);
        setShowConfirm(false);
        clearFlashes('files');
        setLoadingMessage('Deleting files...');

        deleteFiles(uuid, directory, selectedFiles)
            .then(async () => {
                await mutate((files) => files!.filter((f) => selectedFiles.indexOf(f.name) < 0), false);
                setSelectedFiles([]);
            })
            .catch(async (error) => {
                await mutate();
                clearAndAddHttpError({ key: 'files', error });
            })
            .then(() => setLoading(false));
    };

    return (
        <>
            <div className={`pointer-events-none fixed bottom-0 z-20 left-0 right-0 flex justify-center`}>
                <SpinnerOverlay visible={loading} size={'large'} fixed>
                    {loadingMessage}
                </SpinnerOverlay>
                <Dialog.Confirm
                    title={selectedFiles.length === 1 ? 'Delete File' : 'Delete Files'}
                    open={showConfirm}
                    confirm={'Delete'}
                    onClose={() => setShowConfirm(false)}
                    onConfirmed={onClickConfirmDeletion}
                    loading={loading}
                >
                    <p className='mb-3 text-sm'>
                        Are you sure you want to delete{' '}
                        <span className='font-semibold text-zinc-50'>
                            {selectedFiles.length === 1 ? '1 file' : `${selectedFiles.length} files`}
                        </span>
                        ? This is a permanent action and the files cannot be recovered.
                    </p>
                    <div className='max-h-48 overflow-y-auto rounded-md border border-[#ffffff12] bg-[#0e0e0e] divide-y divide-[#ffffff08]'>
                        {selectedFiles.slice(0, 50).map((file) => (
                            <div
                                key={file}
                                className='px-3 py-1.5 text-xs font-mono text-zinc-300 truncate'
                                title={file}
                            >
                                {file}
                            </div>
                        ))}
                        {selectedFiles.length > 50 && (
                            <div className='px-3 py-1.5 text-xs italic text-zinc-500'>
                                and {selectedFiles.length - 50} more…
                            </div>
                        )}
                    </div>
                </Dialog.Confirm>
                {showMove && (
                    <RenameFileModal
                        files={selectedFiles}
                        visible
                        appear
                        useMoveTerminology
                        onDismissed={() => setShowMove(false)}
                    />
                )}
                <FadeTransition duration='duration-75' show={selectedFiles.length > 0} appear unmount>
                    <div
                        className={
                            'pointer-events-none fixed bottom-0 left-0 right-0 mb-6 flex justify-center w-full z-50'
                        }
                    >
                        <div className='pointer-events-auto flex flex-col items-center gap-3 rounded-sm bg-black/50 p-4'>
                            <span className='text-sm font-semibold text-zinc-200' aria-live='polite'>
                                {selectedFiles.length} {selectedFiles.length === 1 ? 'item' : 'items'} selected
                            </span>
                            <div className='flex items-center gap-2 sm:gap-4'>
                                <ActionButton onClick={() => setShowMove(true)} disabled={loading}>
                                    {loading && loadingMessage.includes('Moving') && <Spinner size='small' isWhite />}
                                    Move
                                </ActionButton>
                                <ActionButton onClick={onClickCompress} disabled={loading}>
                                    {loading && loadingMessage.includes('Archiving') && (
                                        <Spinner size='small' isWhite />
                                    )}
                                    Archive
                                </ActionButton>
                                <ActionButton variant='danger' onClick={() => setShowConfirm(true)} disabled={loading}>
                                    {loading && loadingMessage.includes('Deleting') && <Spinner size='small' isWhite />}
                                    Delete
                                </ActionButton>
                            </div>
                        </div>
                    </div>
                </FadeTransition>
            </div>
        </>
    );
};

export default MassActionsBar;

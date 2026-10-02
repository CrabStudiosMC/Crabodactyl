// Modified by Crabodactyl.
import { encodePathSegments, joinServerPath } from '@/helpers';
import {
    BarsPlay,
    Copy,
    FileArrowDown,
    FileZipper,
    Magnifier,
    PencilToLine,
    Shield,
    TrashBin,
} from '@gravity-ui/icons';
import { memo, useState } from 'react';
import isEqual from 'react-fast-compare';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import Can from '@/components/elements/Can';
import { ContextMenuContent, ContextMenuItem } from '@/components/elements/ContextMenu';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';
import ChmodFileModal from '@/components/server/files/ChmodFileModal';
import RenameFileModal from '@/components/server/files/RenameFileModal';

import { httpErrorToHuman } from '@/api/http';
import compressFiles from '@/api/server/files/compressFiles';
import copyFile from '@/api/server/files/copyFile';
import decompressFiles from '@/api/server/files/decompressFiles';
import deleteFiles from '@/api/server/files/deleteFiles';
import getFileDownloadUrl from '@/api/server/files/getFileDownloadUrl';
import { FileObject } from '@/api/server/files/loadDirectory';

import { ServerContext } from '@/state/server';

import useFileManagerSwr from '@/plugins/useFileManagerSwr';
import useFlash from '@/plugins/useFlash';

type ModalType = 'rename' | 'move' | 'chmod';

const FileDropdownMenu = ({ file, onPreview }: { file: FileObject; onPreview?: () => void }) => {
    const [modal, setModal] = useState<ModalType | null>(null);
    const [showConfirmation, setShowConfirmation] = useState(false);

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const navigate = useNavigate();
    const { mutate } = useFileManagerSwr();
    const { clearAndAddHttpError, clearFlashes } = useFlash();
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    const doDeletion = async () => {
        clearFlashes('files');

        await mutate((files) => files!.filter((f) => f.key !== file.key), false);

        deleteFiles(uuid, directory, [file.name]).catch((error) => {
            mutate();
            clearAndAddHttpError({ key: 'files', error });
        });

        setShowConfirmation(false);
    };

    const doCopy = () => {
        clearFlashes('files');

        const toastId = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>Duplicating {file.name}…</span>
            </span>,
            { icon: <span aria-hidden /> },
        );

        copyFile(uuid, joinServerPath(directory, file.name))
            .then(() => mutate())
            .then(() => {
                toast.success(`Duplicated ${file.name}`);
                setTimeout(() => toast.dismiss(toastId), 1200);
            })
            .catch((error) => {
                toast.error(httpErrorToHuman(error) || 'Failed to duplicate');
                setTimeout(() => toast.dismiss(toastId), 1200);
                clearAndAddHttpError({ key: 'files', error });
            });
    };

    const doDownload = () => {
        clearFlashes('files');

        getFileDownloadUrl(uuid, joinServerPath(directory, file.name))
            .then((url) => {
                // @ts-expect-error this is valid
                window.location = url;
            })
            .catch((error) => clearAndAddHttpError({ key: 'files', error }));
    };

    const doArchive = () => {
        clearFlashes('files');
        toast.info('Archiving files...');

        compressFiles(uuid, directory, [file.name])
            .then(() => mutate())
            .then(() => toast.success('Files successfully archived.'))
            .catch((error) => clearAndAddHttpError({ key: 'files', error }));
    };

    const doUnarchive = () => {
        clearFlashes('files');

        // Embed the spinner inside the message so it's part of the rendered
        // toast body. Sonner's `icon` prop sticks across status transitions
        // when reused via `id`, which was making the spinner appear on the
        // success toast instead of the loading one.
        const toastId = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>Unarchiving {file.name}…</span>
            </span>,
            // Empty icon overrides sonner's default loading spinner so we only
            // see the one embedded in the message body above.
            { icon: <span aria-hidden /> },
        );

        decompressFiles(uuid, directory, file.name)
            .then(() => mutate())
            .then(() => {
                // Fire a fresh success toast so the user sees a clear state
                // change, then let the loading toast linger briefly before
                // fading out instead of swapping in place.
                toast.success(`Unarchived ${file.name}`);
                setTimeout(() => toast.dismiss(toastId), 1200);
            })
            .catch((error) => {
                toast.error(httpErrorToHuman(error) || 'Failed to unarchive');
                setTimeout(() => toast.dismiss(toastId), 1200);
                clearAndAddHttpError({ key: 'files', error });
            });
    };

    return (
        <>
            <Dialog.Confirm
                open={showConfirmation}
                onClose={() => setShowConfirmation(false)}
                title={`Delete ${file.isFile ? 'File' : 'Directory'}`}
                confirm={'Delete'}
                onConfirmed={doDeletion}
            >
                You will not be able to recover the contents of
                <span className={'font-semibold text-zinc-50'}> {file.name}</span> once deleted.
            </Dialog.Confirm>
            {modal ? (
                modal === 'chmod' ? (
                    <ChmodFileModal
                        visible
                        appear
                        files={[{ file: file.name, mode: file.modeBits }]}
                        onDismissed={() => setModal(null)}
                    />
                ) : (
                    <RenameFileModal
                        visible
                        appear
                        files={[file.name]}
                        useMoveTerminology={modal === 'move'}
                        onDismissed={() => setModal(null)}
                    />
                )
            ) : null}
            <ContextMenuContent className='flex flex-col gap-1'>
                {onPreview && (
                    <ContextMenuItem className='flex gap-2' onSelect={onPreview}>
                        <Magnifier className='h-4! w-4!' fill='currentColor' />
                        <span>Preview</span>
                    </ContextMenuItem>
                )}
                {onPreview && file.isEditable() && (
                    <Can action={'file.read-content'}>
                        <ContextMenuItem
                            className='flex gap-2'
                            onSelect={() =>
                                navigate(
                                    `/server/${id}/files/edit${encodePathSegments(joinServerPath(directory, file.name))}`,
                                )
                            }
                        >
                            <PencilToLine className='h-4! w-4!' fill='currentColor' />
                            <span>Edit</span>
                        </ContextMenuItem>
                    </Can>
                )}
                <Can action={'file.update'}>
                    <ContextMenuItem className='flex gap-2' onSelect={() => setModal('rename')}>
                        <PencilToLine className='h-4! w-4!' fill='currentColor' />
                        <span>Rename</span>
                    </ContextMenuItem>
                    <ContextMenuItem className='flex gap-2' onSelect={() => setModal('move')}>
                        <BarsPlay className='h-4! w-4!' fill='currentColor' />
                        <span>Move</span>
                    </ContextMenuItem>
                    <ContextMenuItem className='flex gap-2' onSelect={() => setModal('chmod')}>
                        <Shield className='h-4! w-4!' fill='currentColor' />
                        <span>Permissions</span>
                    </ContextMenuItem>
                </Can>
                {file.isFile && (
                    <Can action={'file.create'}>
                        <ContextMenuItem className='flex gap-2' onClick={doCopy}>
                            <Copy className='h-4! w-4!' fill='currentColor' />
                            <span>Duplicate</span>
                        </ContextMenuItem>
                    </Can>
                )}
                {file.isArchiveType() ? (
                    <Can action={'file.create'}>
                        <ContextMenuItem className='flex gap-2' onSelect={doUnarchive} title={'Unarchive'}>
                            <FileZipper className='h-4! w-4!' fill='currentColor' />
                            <span>Unarchive</span>
                        </ContextMenuItem>
                    </Can>
                ) : (
                    <Can action={'file.archive'}>
                        <ContextMenuItem className='flex gap-2' onSelect={doArchive}>
                            <FileZipper className='h-4! w-4!' fill='currentColor' />
                            <span>Archive</span>
                        </ContextMenuItem>
                    </Can>
                )}
                {file.isFile && (
                    <ContextMenuItem className='flex gap-2' onSelect={doDownload}>
                        <FileArrowDown className='h-4! w-4!' fill='currentColor' />
                        <span>Download</span>
                    </ContextMenuItem>
                )}
                <Can action={'file.delete'}>
                    <ContextMenuItem
                        className='flex gap-2 text-red-400 focus:text-red-300'
                        onSelect={() => setShowConfirmation(true)}
                    >
                        <TrashBin className='h-4! w-4!' fill='currentColor' />
                        <span>Delete</span>
                    </ContextMenuItem>
                </Can>
            </ContextMenuContent>
        </>
    );
};

export default memo(FileDropdownMenu, isEqual);

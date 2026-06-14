// Modified by Crabodactyl.
import { TriangleExclamation, Xmark } from '@gravity-ui/icons';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useContext, useEffect, useState } from 'react';

import ActionButton from '@/components/elements/ActionButton';
import Code from '@/components/elements/Code';
import { Dialog, DialogWrapperContext } from '@/components/elements/dialog';

import asDialog from '@/hoc/asDialog';

import type { UploadOperation } from '@/lib/uploads';

import { ServerContext } from '@/state/server';

// million-ignore
const CircleProgress = ({ progress, className }: { progress: number; className?: string }) => {
    const radius = 12;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (Math.min(100, Math.max(0, progress)) / 100) * circumference;

    return (
        <svg className={className} viewBox='0 0 32 32'>
            <circle
                stroke='currentColor'
                strokeWidth='4'
                fill='transparent'
                r={radius}
                cx='16'
                cy='16'
                className='opacity-25'
            />
            <circle
                className='transition-all duration-300'
                stroke='currentColor'
                strokeWidth='4'
                strokeLinecap='round'
                fill='transparent'
                r={radius}
                cx='16'
                cy='16'
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                transform='rotate(-90 16 16)'
            />
        </svg>
    );
};

const operationProgress = (operation: UploadOperation): number => {
    if (operation.status === 'complete') {
        return 100;
    }
    if (operation.totalBytes === 0) {
        return operation.status === 'uploading' ? 0 : 100;
    }

    return (operation.loadedBytes / operation.totalBytes) * 100;
};

const operationDetail = (operation: UploadOperation): string => {
    if (operation.status === 'cancelled') {
        return 'Cancelled';
    }
    if (operation.totalFiles === 0) {
        return operation.status === 'uploading' ? 'Creating folders…' : 'Folders created';
    }

    return `${operation.completedFiles.toLocaleString()} of ${operation.totalFiles.toLocaleString()} files`;
};

const UploadOperationRow = ({ operation }: { operation: UploadOperation }) => {
    const [expanded, setExpanded] = useState(false);
    const cancelUploadOperation = ServerContext.useStoreActions((actions) => actions.files.cancelUploadOperation);
    const removeUploadOperation = ServerContext.useStoreActions((actions) => actions.files.removeUploadOperation);

    const failed = operation.failures.length;

    return (
        <div className='bg-zinc-700 p-3 rounded-sm'>
            <div className='flex items-center space-x-3'>
                <Tooltip.Root delayDuration={200}>
                    <Tooltip.Trigger asChild>
                        <div className='shrink-0'>
                            {operation.status === 'partial' ? (
                                <TriangleExclamation width={22} height={22} className='text-red-400' />
                            ) : (
                                <CircleProgress progress={operationProgress(operation)} className='w-6 h-6' />
                            )}
                        </div>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                        <Tooltip.Content
                            side='left'
                            className='px-2 py-1 text-sm bg-gray-800 text-gray-100 rounded shadow-lg z-9999'
                            sideOffset={5}
                        >
                            {`${Math.floor(operationProgress(operation))}%`}
                            <Tooltip.Arrow className='fill-gray-800' />
                        </Tooltip.Content>
                    </Tooltip.Portal>
                </Tooltip.Root>
                <div className='flex-1 min-w-0'>
                    <Code className='block truncate'>{operation.label}</Code>
                    <p className='text-xs text-zinc-400 mt-1'>
                        {operationDetail(operation)}
                        {failed > 0 && <span className='text-red-400'> — {failed.toLocaleString()} failed</span>}
                    </p>
                </div>
                {operation.status === 'uploading' ? (
                    <Tooltip.Root delayDuration={200}>
                        <Tooltip.Trigger asChild>
                            <ActionButton
                                variant='secondary'
                                size='sm'
                                onClick={() => cancelUploadOperation(operation.id)}
                                className='hover:!text-red-400'
                            >
                                <Xmark />
                            </ActionButton>
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                            <Tooltip.Content
                                side='right'
                                className='px-2 py-1 text-sm bg-gray-800 text-red-400 rounded shadow-lg z-9999'
                                sideOffset={5}
                            >
                                Cancel
                                <Tooltip.Arrow className='fill-gray-800' />
                            </Tooltip.Content>
                        </Tooltip.Portal>
                    </Tooltip.Root>
                ) : operation.status === 'partial' ? (
                    <>
                        <ActionButton variant='secondary' size='sm' onClick={() => setExpanded((value) => !value)}>
                            {expanded ? 'Hide' : 'View'}
                        </ActionButton>
                        <ActionButton
                            variant='secondary'
                            size='sm'
                            onClick={() => removeUploadOperation(operation.id)}
                            className='hover:!text-red-400'
                        >
                            <Xmark />
                        </ActionButton>
                    </>
                ) : null}
            </div>
            {expanded && failed > 0 && (
                <div className='mt-3 space-y-1 max-h-48 overflow-y-auto'>
                    {operation.failures.map((failure, index) => (
                        <div key={`${failure.path}-${index}`} className='text-xs bg-zinc-800 rounded-sm px-2 py-1.5'>
                            <Code className='block truncate'>{failure.path}</Code>
                            <p className='text-red-400 mt-0.5'>{failure.message}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

const FileUploadList = () => {
    const { close } = useContext(DialogWrapperContext);
    const clearUploadOperations = ServerContext.useStoreActions((actions) => actions.files.clearUploadOperations);
    const operations = ServerContext.useStoreState((state) => Object.values(state.files.uploadOperations));

    return (
        <Tooltip.Provider>
            <div className={'space-y-2 mt-6'}>
                {operations.map((operation) => (
                    <UploadOperationRow key={operation.id} operation={operation} />
                ))}
                <Dialog.Footer>
                    <ActionButton variant='danger' onClick={() => clearUploadOperations()}>
                        Cancel Uploads
                    </ActionButton>
                    <ActionButton variant='secondary' onClick={close}>
                        Close
                    </ActionButton>
                </Dialog.Footer>
            </div>
        </Tooltip.Provider>
    );
};

const FileUploadListDialog = asDialog({
    title: 'Uploads',
    description: 'Track active uploads and review any failures.',
})(FileUploadList);

// million-ignore
const FileManagerStatus = () => {
    const [open, setOpen] = useState(false);

    const counts = ServerContext.useStoreState((state) => {
        const operations = Object.values(state.files.uploadOperations);

        return {
            total: operations.length,
            uploading: operations.filter((operation) => operation.status === 'uploading').length,
        };
    });

    useEffect(() => {
        if (counts.total === 0) {
            setOpen(false);
        }
    }, [counts.total]);

    return (
        <>
            <Tooltip.Provider>
                {counts.total > 0 && (
                    <Tooltip.Root delayDuration={200}>
                        <Tooltip.Trigger asChild>
                            <ActionButton
                                variant='secondary'
                                size='sm'
                                className='w-10 h-10 p-0'
                                onClick={() => {
                                    setOpen(true);
                                }}
                            >
                                {counts.uploading > 0 ? (
                                    <svg
                                        className='animate-spin h-5 w-5 text-white'
                                        xmlns='http://www.w3.org/2000/svg'
                                        fill='none'
                                        viewBox='0 0 24 24'
                                    >
                                        <circle
                                            className='opacity-25'
                                            cx='12'
                                            cy='12'
                                            r='10'
                                            stroke='currentColor'
                                            strokeWidth='4'
                                        ></circle>
                                        <path
                                            className='opacity-75'
                                            fill='currentColor'
                                            d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z'
                                        ></path>
                                    </svg>
                                ) : (
                                    <TriangleExclamation width={20} height={20} className='text-red-400' />
                                )}
                            </ActionButton>
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                            <Tooltip.Content
                                side='top'
                                className='px-2 py-1 text-sm bg-gray-800 text-gray-100 rounded shadow-lg'
                                sideOffset={5}
                            >
                                {counts.uploading > 0
                                    ? `${counts.uploading} upload${counts.uploading === 1 ? '' : 's'} in progress, click to view`
                                    : 'Some uploads had failures, click to view'}
                            </Tooltip.Content>
                        </Tooltip.Portal>
                    </Tooltip.Root>
                )}
                <FileUploadListDialog open={open} onClose={() => setOpen(false)} />
            </Tooltip.Provider>
        </>
    );
};

export default FileManagerStatus;

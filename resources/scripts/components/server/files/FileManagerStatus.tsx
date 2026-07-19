// Modified by Crabodactyl.
import { useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';

import type { UploadOperation } from '@/lib/uploads';

import { ServerContext } from '@/state/server';

const toastIdFor = (operationId: string) => `upload:${operationId}`;

const operationProgress = (operation: UploadOperation): number => {
    if (operation.status === 'complete') {
        return 100;
    }
    if (operation.totalBytes <= 0) {
        return 0;
    }

    return Math.min(100, Math.max(0, (operation.loadedBytes / operation.totalBytes) * 100));
};

// million-ignore -- Million mangles raw SVG circle nodes when optimizing this component.
const CircleProgress = ({ operation }: { operation: UploadOperation }) => {
    const radius = 12;
    const circumference = 2 * Math.PI * radius;
    const progress = operationProgress(operation);
    const offset = circumference - (progress / 100) * circumference;
    const failed = operation.status === 'partial';
    const complete = operation.status === 'complete';

    return (
        <svg
            aria-hidden='true'
            className={`h-7 w-7 shrink-0 ${failed ? 'text-red-400' : complete ? 'text-emerald-400' : 'text-zinc-200'}`}
            viewBox='0 0 32 32'
        >
            <circle cx='16' cy='16' r={radius} fill='none' stroke='currentColor' strokeWidth='3' opacity='0.2' />
            <circle
                className='transition-all duration-300 ease-out'
                cx='16'
                cy='16'
                r={radius}
                fill='none'
                stroke='currentColor'
                strokeWidth='3'
                strokeLinecap='round'
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                transform='rotate(-90 16 16)'
            />
            {failed && (
                <text
                    x='16'
                    y='16.5'
                    dominantBaseline='middle'
                    textAnchor='middle'
                    fill='currentColor'
                    fontSize='7'
                    fontWeight='600'
                >
                    !
                </text>
            )}
        </svg>
    );
};

const operationDetail = (operation: UploadOperation): string => {
    if (operation.totalFiles === 0) {
        if (operation.status === 'uploading') return 'Creating folders…';
        if (operation.status === 'complete') return 'Folders created';
        return `${operation.failures.length.toLocaleString()} folder${operation.failures.length === 1 ? '' : 's'} failed`;
    }

    if (operation.status === 'partial') {
        return `${operation.completedFiles.toLocaleString()} of ${operation.totalFiles.toLocaleString()} uploaded · ${operation.failures.length.toLocaleString()} failed`;
    }
    if (operation.status === 'complete') {
        return `${operation.totalFiles.toLocaleString()} file${operation.totalFiles === 1 ? '' : 's'} uploaded`;
    }

    return `${operation.totalFiles.toLocaleString()} file${operation.totalFiles === 1 ? '' : 's'}`;
};

const NotificationMessage = ({ operation }: { operation: UploadOperation }) => {
    const failed = operation.status === 'partial';
    const complete = operation.status === 'complete';
    const firstFailure = operation.failures[0];
    const title = failed ? 'Upload finished with errors' : complete ? 'Upload complete' : 'Uploading';
    const failureDetail = firstFailure
        ? `${firstFailure.path} — ${firstFailure.message}${operation.failures.length > 1 ? ` (+${operation.failures.length - 1} more)` : ''}`
        : undefined;
    const details = complete
        ? operation.totalFiles === 1
            ? `${operation.label} uploaded`
            : operationDetail(operation)
        : [operation.label, operationDetail(operation), failureDetail].filter(Boolean).join(' · ');

    return (
        <span className='flex w-full min-w-0 items-center gap-2 overflow-hidden text-left'>
            {operation.status === 'uploading' && <CircleProgress operation={operation} />}
            <span className='flex min-w-0 flex-1 flex-col overflow-hidden'>
                <span className='text-sm font-medium text-zinc-100'>{title}</span>
                <span
                    className={`block max-w-full truncate text-xs ${failed ? 'text-red-300' : 'text-zinc-400'}`}
                    title={details}
                >
                    {details}
                </span>
            </span>
        </span>
    );
};

// Keeps one standard Sonner notification in sync with each upload gesture.
// Mounted at the server-router level so it stays active between server pages.
const FileManagerStatus = () => {
    const previousToastIds = useRef<Set<string>>(new Set());
    const operationsById = ServerContext.useStoreState((state) => state.files.uploadOperations);
    const removeUploadOperation = ServerContext.useStoreActions((actions) => actions.files.removeUploadOperation);
    const operations = useMemo(() => Object.values(operationsById), [operationsById]);
    const hasActiveUploads = useMemo(
        () => operations.some((operation) => operation.status === 'uploading'),
        [operations],
    );

    useEffect(() => {
        if (!hasActiveUploads) {
            return;
        }

        const preventUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', preventUnload);
        return () => window.removeEventListener('beforeunload', preventUnload);
    }, [hasActiveUploads]);

    useEffect(() => {
        const currentToastIds = new Set<string>();

        operations.forEach((operation) => {
            const toastId = toastIdFor(operation.id);

            if (operation.status === 'cancelled') {
                toast.dismiss(toastId);
                return;
            }

            currentToastIds.add(toastId);
            const options = {
                id: toastId,
                classNames: {
                    content: 'min-w-0 flex-1 overflow-hidden',
                    title: 'min-w-0 w-full overflow-hidden',
                },
            };

            if (operation.status === 'uploading') {
                toast(<NotificationMessage operation={operation} />, {
                    ...options,
                    duration: Infinity,
                    dismissible: false,
                });
            } else if (operation.status === 'complete') {
                toast.success(<NotificationMessage operation={operation} />, {
                    ...options,
                    duration: 3_500,
                    onAutoClose: () => removeUploadOperation(operation.id),
                    onDismiss: () => removeUploadOperation(operation.id),
                });
            } else {
                toast.error(<NotificationMessage operation={operation} />, {
                    ...options,
                    duration: 6_000,
                    onAutoClose: () => removeUploadOperation(operation.id),
                    onDismiss: () => removeUploadOperation(operation.id),
                });
            }
        });

        previousToastIds.current.forEach((toastId) => {
            if (!currentToastIds.has(toastId)) {
                toast.dismiss(toastId);
            }
        });
        previousToastIds.current = currentToastIds;
    }, [operations, removeUploadOperation]);

    useEffect(
        () => () => {
            previousToastIds.current.forEach((toastId) => toast.dismiss(toastId));
        },
        [],
    );

    return null;
};

export default FileManagerStatus;

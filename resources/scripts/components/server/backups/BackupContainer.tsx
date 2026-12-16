// Modified by Crabodactyl.
import { ArrowDownToLine, Copy, CopyCheck } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { Form, Formik, Field as FormikField, FormikHelpers, useFormikContext } from 'formik';
import { createContext, lazy, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { boolean, object, string } from 'yup';

import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { Checkbox } from '@/components/elements/CheckboxNew';
import Field from '@/components/elements/Field';
import FormikFieldWrapper from '@/components/elements/FormikFieldWrapper';
import FormikSwitchV2 from '@/components/elements/FormikSwitchV2';
import { Textarea } from '@/components/elements/Input';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import Modal, { RequiredModalProps } from '@/components/elements/Modal';
import Pagination from '@/components/elements/Pagination';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import TableEmptyState from '@/components/elements/TableEmptyState';
import { SocketEvent } from '@/components/server/events';

import { httpErrorToHuman } from '@/api/http';
import deleteAllServerBackups, {
    getActiveDeleteAllBackupsJobs,
    getDeleteAllBackupsJob,
} from '@/api/server/backups/deleteAllServerBackups';
import { Context as ServerBackupContext } from '@/api/swr/getServerBackups';
import getServerBackups from '@/api/swr/getServerBackups';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

import { usePermissions } from '@/plugins/usePermissions';
import useWebsocketEvent from '@/plugins/useWebsocketEvent';

import MaintenanceStatusButton from './BackupIntegrityStatus';
import {
    DELETE_ALL_CONFIRMATION_PHRASE,
    DeleteAllJobIdentity,
    DeleteAllJobUpdate,
    deleteAllIdentityFromJob,
    deleteAllUpdateMatchesJob,
    isActiveDeleteAllStatus,
    isDeleteAllConfirmationValid,
    parseDeleteAllJobUpdate,
} from './deleteAllState';
import { cancelTrack, completeDelete, trackDelete } from './deleteToastTracker';
import { cancelPruneTrack, completePrune, failPrune, trackPrune } from './pruneToastTracker';
import { useUnifiedBackups } from './useUnifiedBackups';

const BackupItemElytra = lazy(() => import('./elytra/BackupItem'));
const BULK_DELETE_PHRASE = 'DELETE';

// Context to share live backup progress across components
export const LiveProgressContext = createContext<
    Record<
        string,
        {
            status: string;
            progress: number;
            message: string;
            canRetry: boolean;
            lastUpdated: string;
            completed: boolean;
            isDeletion: boolean;
            backupName?: string;
        }
    >
>({});

// Helper function to format storage values
const formatStorage = (mb: number | undefined | null): string => {
    if (mb === null || mb === undefined) {
        return '0MB';
    }
    if (mb >= 1024) {
        return `${(mb / 1024).toFixed(1)}GB`;
    }
    return `${mb.toFixed(1)}MB`;
};

interface BackupValues {
    name: string;
    ignored: string;
    isLocked: boolean;
}

const ModalContent = ({ ...props }: RequiredModalProps) => {
    const { isSubmitting } = useFormikContext<BackupValues>();

    return (
        <Modal {...props} showSpinnerOverlay={isSubmitting} title='Create server backup'>
            <Form>
                <Field
                    name={'name'}
                    label={'Backup name'}
                    description={'If provided, the name that should be used to reference this backup.'}
                />
                <div className={`mt-6 flex flex-col`}>
                    <FormikFieldWrapper
                        className='flex flex-col gap-2'
                        name={'ignored'}
                        label={'Ignored Files & Directories'}
                        description={`
                            Enter the files or folders to ignore while generating this backup. Leave blank to use
                            the contents of the .pyroignore file in the root of the server directory if present.
                            Wildcard matching of files and folders is supported in addition to negating a rule by
                            prefixing the path with an exclamation point.
                        `}
                    >
                        <FormikField
                            as={Textarea}
                            className='px-4 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm'
                            name={'ignored'}
                            rows={6}
                        />
                    </FormikFieldWrapper>
                </div>
                <Can action={'backup.delete'}>
                    <div className={`my-6`}>
                        <FormikSwitchV2
                            name={'isLocked'}
                            label={'Locked'}
                            description={'Prevents this backup from being deleted until explicitly unlocked.'}
                        />
                    </div>
                </Can>
                <div className={`flex justify-end mb-6`}>
                    <ActionButton variant='primary' type={'submit'} disabled={isSubmitting}>
                        {isSubmitting && <Spinner size='small' isWhite />}
                        {isSubmitting ? 'Creating backup...' : 'Start backup'}
                    </ActionButton>
                </div>
            </Form>
        </Modal>
    );
};

const BackupContainer = () => {
    const { page, setPage } = useContext(ServerBackupContext);
    const liveProgress = useContext(LiveProgressContext);
    const [createModalVisible, setCreateModalVisible] = useState(false);
    const [deleteAllModalVisible, setDeleteAllModalVisible] = useState(false);
    const [isDeletingAll, setIsDeletingAll] = useState(false);
    const [isHydratingDeleteAll, setIsHydratingDeleteAll] = useState(true);
    const [deleteAllConfirm, setDeleteAllConfirm] = useState('');
    const [deleteAllPassword, setDeleteAllPassword] = useState('');
    const [deleteAllTotpCode, setDeleteAllTotpCode] = useState('');
    const deleteAllJobRef = useRef<DeleteAllJobIdentity | null>(null);
    const deleteAllPhaseRef = useRef<'idle' | 'hydrating' | 'submitting' | 'active'>('idle');
    const pendingDeleteAllUpdateRef = useRef<DeleteAllJobUpdate | null>(null);

    // Bulk operations state
    const [selectedBackups, setSelectedBackups] = useState<Set<string>>(new Set());
    const [bulkDeleteModalVisible, setBulkDeleteModalVisible] = useState(false);
    const [isBulkDeleting, setIsBulkDeleting] = useState(false);
    const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState('');
    const [isPruning, setIsPruning] = useState(false);
    const [bulkPhraseCopied, setBulkPhraseCopied] = useState(false);

    const copyBulkPhrase = async () => {
        try {
            await navigator.clipboard.writeText(BULK_DELETE_PHRASE);
            setBulkPhraseCopied(true);
            setTimeout(() => setBulkPhraseCopied(false), 1500);
        } catch {
            toast.error('Failed to copy to clipboard.');
        }
    };

    const { backups, backupCount, storage, pagination, error, isValidating, createBackup, retryBackup, refresh } =
        useUnifiedBackups();

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const backupLimit = ServerContext.useStoreState((state) => state.server.data!.featureLimits.backups);
    const backupStorageLimit = ServerContext.useStoreState((state) => state.server.data!.featureLimits.backupStorageMb);
    const hasTwoFactor = useStoreState((state: ApplicationStore) => state.user.data?.useTotp || false);
    const [canDeleteBackups] = usePermissions(['backup.delete']);
    const deleteAllToastId = `backup:delete-all:${uuid}`;

    const showDeleteAllLoadingToast = useCallback(() => {
        toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>Deleting backup repository…</span>
            </span>,
            { id: deleteAllToastId, icon: <span aria-hidden /> },
        );
    }, [deleteAllToastId]);

    const clearSelection = useCallback(() => {
        setSelectedBackups(new Set());
    }, []);

    // Check if any backup operation is in progress
    const hasActiveOperation = Object.values(liveProgress).some((op) => !op.completed);

    // Backup creation gating. Manual backups are never auto-rotated, so the "New
    // Backup" button is shown disabled (with an explanatory tooltip) rather than
    // hidden when the server is at its backup count limit, over its storage limit,
    // while another operation is running, or when backups are disabled entirely.
    const backupsDisabled = backupLimit === 0;
    const atCountLimit = backupLimit !== null && backupLimit !== 0 && backupCount >= backupLimit;
    const overStorageLimit = Boolean(backupStorageLimit) && Boolean(storage?.is_over_limit);
    const createDisabled =
        backupsDisabled ||
        atCountLimit ||
        overStorageLimit ||
        hasActiveOperation ||
        isPruning ||
        isDeletingAll ||
        isBulkDeleting;
    const createDisabledReason = backupsDisabled
        ? 'Backups are disabled for this server.'
        : atCountLimit
          ? "You've reached this server's backup limit. Unlock or delete a backup to free up space."
          : overStorageLimit
            ? "You've reached this server's backup storage limit. Delete a backup to free up space."
            : isDeletingAll
              ? 'Please wait for the backup repository deletion to finish.'
              : isPruning
                ? 'Please wait for repository maintenance to finish.'
                : isBulkDeleting
                  ? 'Please wait for the selected backups to be deleted.'
                  : hasActiveOperation
                    ? 'Please wait for the current backup operation to finish.'
                    : '';

    const submitBackup = async (values: BackupValues, { setSubmitting }: FormikHelpers<BackupValues>) => {
        try {
            await createBackup(values.name, values.ignored, values.isLocked);
            setSubmitting(false);
            setCreateModalVisible(false);
        } catch (error) {
            toast.error(httpErrorToHuman(error) || 'Failed to start backup');
            setSubmitting(false);
        }
    };

    const processDeleteAllUpdate = useCallback(
        (update: DeleteAllJobUpdate, bufferDuringTransition = true) => {
            if (
                bufferDuringTransition &&
                (deleteAllPhaseRef.current === 'hydrating' || deleteAllPhaseRef.current === 'submitting')
            ) {
                pendingDeleteAllUpdateRef.current = update;
                return;
            }
            if (!deleteAllUpdateMatchesJob(update, deleteAllJobRef.current)) return;

            if (isActiveDeleteAllStatus(update.status)) {
                deleteAllJobRef.current = {
                    panelJobId: update.panelJobId ?? deleteAllJobRef.current?.panelJobId ?? null,
                    elytraJobId: update.elytraJobId ?? deleteAllJobRef.current?.elytraJobId ?? null,
                };
                deleteAllPhaseRef.current = 'active';
                setIsDeletingAll(true);
                showDeleteAllLoadingToast();

                return;
            }

            const wasTracked = deleteAllPhaseRef.current !== 'idle' || deleteAllJobRef.current !== null;
            deleteAllPhaseRef.current = 'idle';
            deleteAllJobRef.current = null;
            pendingDeleteAllUpdateRef.current = null;
            setIsDeletingAll(false);

            if (wasTracked) {
                if (update.status === 'completed') {
                    toast.success('Backup repository deleted', { id: deleteAllToastId });
                    clearSelection();
                } else {
                    toast.error(update.error || update.message || 'Backup repository deletion failed', {
                        id: deleteAllToastId,
                    });
                }
            }

            // Elytra can publish its terminal websocket event just before the
            // Panel commits the asynchronous completion callback.
            void refresh();
            window.setTimeout(() => void refresh(), 1500);
        },
        [clearSelection, deleteAllToastId, refresh, showDeleteAllLoadingToast],
    );

    useEffect(() => {
        let cancelled = false;
        deleteAllPhaseRef.current = 'hydrating';
        deleteAllJobRef.current = null;
        pendingDeleteAllUpdateRef.current = null;
        setIsDeletingAll(false);
        setIsHydratingDeleteAll(true);

        const drainBufferedUpdate = () => {
            const pendingUpdate = pendingDeleteAllUpdateRef.current;
            pendingDeleteAllUpdateRef.current = null;
            if (pendingUpdate !== null) processDeleteAllUpdate(pendingUpdate, false);
        };

        getActiveDeleteAllBackupsJobs(uuid)
            .then((jobs) => {
                if (cancelled) return;
                const active = jobs.find((job) => ['pending', 'submitted', 'running'].includes(job.status));
                if (active) {
                    deleteAllJobRef.current = deleteAllIdentityFromJob(active);
                    deleteAllPhaseRef.current = 'active';
                    setIsDeletingAll(true);
                    showDeleteAllLoadingToast();
                } else {
                    deleteAllPhaseRef.current = 'idle';
                }
                drainBufferedUpdate();
            })
            .catch(() => {
                // The server-side admission guard remains authoritative. A
                // transient hydration failure should not make the page unusable.
                if (cancelled) return;
                deleteAllPhaseRef.current = 'idle';
                drainBufferedUpdate();
            })
            .finally(() => {
                if (!cancelled) setIsHydratingDeleteAll(false);
            });

        return () => {
            cancelled = true;
            toast.dismiss(deleteAllToastId);
        };
    }, [deleteAllToastId, processDeleteAllUpdate, showDeleteAllLoadingToast, uuid]);

    // Elytra normally sends the terminal backup.status frame directly, but a
    // browser can reconnect after that frame and before the Panel callback has
    // committed. Poll the durable Panel job while this repository-wide action
    // is active so a reload or dropped websocket cannot leave the UI stuck.
    useEffect(() => {
        if (!isDeletingAll || deleteAllPhaseRef.current !== 'active') return;

        let cancelled = false;
        let timer: number | undefined;

        const poll = async () => {
            try {
                const panelJobId = deleteAllJobRef.current?.panelJobId;
                if (panelJobId !== null && panelJobId !== undefined) {
                    const job = await getDeleteAllBackupsJob(uuid, panelJobId);
                    if (!cancelled && deleteAllPhaseRef.current === 'active') {
                        processDeleteAllUpdate(
                            {
                                ...deleteAllIdentityFromJob(job),
                                status: job.status,
                                message: job.message ?? null,
                                error: job.error ?? null,
                            },
                            false,
                        );
                    }
                } else {
                    const [active] = await getActiveDeleteAllBackupsJobs(uuid);
                    if (!cancelled && active && deleteAllPhaseRef.current === 'active') {
                        processDeleteAllUpdate(
                            {
                                ...deleteAllIdentityFromJob(active),
                                status: active.status,
                                message: active.message ?? null,
                                error: active.error ?? null,
                            },
                            false,
                        );
                    }
                }
            } catch {
                // A transient request failure is not terminal; the websocket
                // and the next poll remain available to reconcile the job.
            }

            if (!cancelled && deleteAllPhaseRef.current === 'active') {
                timer = window.setTimeout(poll, 3000);
            }
        };

        timer = window.setTimeout(poll, 3000);
        return () => {
            cancelled = true;
            if (timer !== undefined) window.clearTimeout(timer);
        };
    }, [isDeletingAll, processDeleteAllUpdate, uuid]);

    useWebsocketEvent(SocketEvent.BACKUP_STATUS, (raw: unknown) => {
        const deleteAllUpdate = parseDeleteAllJobUpdate(raw);
        if (deleteAllUpdate !== null) {
            processDeleteAllUpdate(deleteAllUpdate);
            return;
        }

        let parsed: Record<string, unknown>;
        try {
            parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>;
        } catch {
            return;
        }
        if (parsed?.operation !== 'prune') return;
        if (parsed?.status === 'completed' || parsed?.status === 'failed') {
            setIsPruning(false);
        }
    });

    const resetDeleteAllForm = () => {
        setDeleteAllModalVisible(false);
        setDeleteAllConfirm('');
        setDeleteAllPassword('');
        setDeleteAllTotpCode('');
    };

    const handleDeleteAll = async () => {
        if (isDeletingAll || isHydratingDeleteAll || hasActiveOperation || isPruning || isBulkDeleting) return;
        if (!isDeleteAllConfirmationValid(deleteAllConfirm)) {
            toast.error(`Type "${DELETE_ALL_CONFIRMATION_PHRASE}" to confirm.`);
            return;
        }
        if (deleteAllPassword === '') {
            toast.error('Your account password is required.');
            return;
        }
        if (hasTwoFactor && deleteAllTotpCode.length !== 6) {
            toast.error('A valid six-digit two-factor authentication code is required.');
            return;
        }

        deleteAllJobRef.current = null;
        pendingDeleteAllUpdateRef.current = null;
        deleteAllPhaseRef.current = 'submitting';
        setIsDeletingAll(true);
        showDeleteAllLoadingToast();

        try {
            const job = await deleteAllServerBackups(uuid, deleteAllPassword, hasTwoFactor, deleteAllTotpCode);
            deleteAllJobRef.current = deleteAllIdentityFromJob(job);
            deleteAllPhaseRef.current = 'active';
            resetDeleteAllForm();

            const pendingUpdate = pendingDeleteAllUpdateRef.current;
            pendingDeleteAllUpdateRef.current = null;
            if (isActiveDeleteAllStatus(job.status)) {
                if (pendingUpdate !== null) processDeleteAllUpdate(pendingUpdate, false);
            } else {
                processDeleteAllUpdate(
                    {
                        ...deleteAllIdentityFromJob(job),
                        status: job.status,
                        message: job.message ?? null,
                        error: job.error ?? null,
                    },
                    false,
                );
            }
        } catch (error) {
            deleteAllPhaseRef.current = 'idle';
            deleteAllJobRef.current = null;
            pendingDeleteAllUpdateRef.current = null;
            setIsDeletingAll(false);
            toast.error(httpErrorToHuman(error) || 'Failed to start backup repository deletion', {
                id: deleteAllToastId,
            });
        }
    };

    const handlePrune = async () => {
        if (isPruning || isDeletingAll || isBulkDeleting || hasActiveOperation) return;
        setIsPruning(true);

        const toastId = toast.loading(
            <span className='flex items-center gap-2'>
                <Spinner size='small' />
                <span>Pruning backup repository…</span>
            </span>,
            { icon: <span aria-hidden /> },
        );
        trackPrune(uuid, toastId);

        try {
            const http = (await import('@/api/http')).default;
            await http.post(`/api/client/servers/elytra/${uuid}/backups/prune`, {});
        } catch (error) {
            cancelPruneTrack(uuid);
            toast.error(httpErrorToHuman(error) || 'Failed to start prune', { id: toastId });
            setIsPruning(false);
        }
    };

    // Bulk selection handlers
    const toggleBackupSelection = (backupUuid: string) => {
        setSelectedBackups((prev) => {
            const newSet = new Set(prev);
            if (newSet.has(backupUuid)) {
                newSet.delete(backupUuid);
            } else {
                newSet.add(backupUuid);
            }
            return newSet;
        });
    };

    const toggleSelectAll = () => {
        if (selectedBackups.size === selectableBackups.length) {
            setSelectedBackups(new Set());
        } else {
            setSelectedBackups(new Set(selectableBackups.map((b) => b.uuid)));
        }
    };

    // Any terminal, panel-backed, unlocked backup can be bulk-deleted — failed
    // ones included. The bulk-delete endpoint sends an empty snapshot_id for a
    // backup with no artifact, which the daemon treats as an idempotent no-op.
    // Still-running (pending/running) and live-only rows aren't selectable.
    const selectableBackups = backups.filter(
        (b) => b.status !== 'running' && b.status !== 'pending' && !b.isLiveOnly && !b.isLocked,
    );

    const handleBulkDelete = async () => {
        if (isBulkDeleting || isDeletingAll || isPruning || hasActiveOperation) return;
        if (bulkDeleteConfirm.trim() !== BULK_DELETE_PHRASE) {
            toast.error(`Type "${BULK_DELETE_PHRASE}" to confirm.`);
            return;
        }

        setIsBulkDeleting(true);

        const selectedUuids = Array.from(selectedBackups);
        const toastIds = new Map<string, string | number>();
        for (const id of selectedUuids) {
            const target = backups.find((b) => b.uuid === id);
            const name = target?.name || 'backup';
            const tId = toast.loading(
                <span className='flex items-center gap-2'>
                    <Spinner size='small' />
                    <span>Deleting {name}…</span>
                </span>,
                { icon: <span aria-hidden /> },
            );
            toastIds.set(id, tId);
            trackDelete(id, tId, name);
        }

        try {
            const http = (await import('@/api/http')).default;
            await http.post(`/api/client/servers/elytra/${uuid}/backups/bulk-delete`, {
                backup_uuids: selectedUuids,
            });

            setBulkDeleteModalVisible(false);
            setBulkDeleteConfirm('');
            clearSelection();

            // Don't refresh() here — see the note in BackupContextMenu.doDeletion.
            // The Elytra completion events arrive per-backup over the WS and the
            // handler in this file optimistically removes each row. Refreshing
            // races with those updates and can revive deleted rows.
        } catch (error) {
            const message = httpErrorToHuman(error) || 'Failed to delete backups';
            for (const id of selectedUuids) {
                cancelTrack(id);
                const tId = toastIds.get(id);
                if (tId !== undefined) toast.error(message, { id: tId });
            }
        } finally {
            setIsBulkDeleting(false);
        }
    };

    useEffect(() => {
        if (!error) return;
        const msg = httpErrorToHuman(error) || 'Failed to load backups';
        toast.error(msg, { id: `error:${msg}` });
    }, [error]);

    // Walk back a page when the current one empties (e.g. after bulk delete).
    useEffect(() => {
        if (!isValidating && backups.length === 0 && page > 1) {
            setPage((p) => Math.max(1, p - 1));
        }
    }, [backups.length, page, isValidating, setPage]);

    if (!backups || (error && isValidating)) {
        return (
            <ServerContentBlock title={'Backups'}>
                <MainPageHeader direction='column' title={'Backups'}>
                    <p className='text-sm text-neutral-400 leading-relaxed'>
                        Create and manage server backups to protect your data. Schedule automated backups, download
                        existing ones, and restore when needed.
                    </p>
                </MainPageHeader>
                <div className='flex items-center justify-center py-12'>
                    <Spinner />
                </div>
            </ServerContentBlock>
        );
    }

    return (
        <ServerContentBlock title={'Backups'}>
            <MainPageHeader
                direction='column'
                title={'Backups'}
                titleChildren={
                    <div className='flex flex-wrap items-center justify-end gap-2'>
                        <MaintenanceStatusButton
                            storage={storage}
                            canPrune={
                                canDeleteBackups === true &&
                                (storage?.has_repository ?? (storage?.repository_usage_mb ?? 0) > 0)
                            }
                            canDeleteRepository={canDeleteBackups === true}
                            isPruning={isPruning}
                            deleteRepositoryDisabled={
                                isHydratingDeleteAll ||
                                hasActiveOperation ||
                                isPruning ||
                                isDeletingAll ||
                                isBulkDeleting
                            }
                            onPrune={handlePrune}
                            onDeleteRepository={() => setDeleteAllModalVisible(true)}
                        />
                        <Can action={'backup.create'}>
                            <div
                                title={createDisabled ? createDisabledReason : undefined}
                                className={createDisabled ? 'cursor-not-allowed' : undefined}
                            >
                                <ActionButton
                                    variant='primary'
                                    onClick={() => setCreateModalVisible(true)}
                                    disabled={createDisabled}
                                >
                                    New Backup
                                </ActionButton>
                            </div>
                        </Can>
                    </div>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Create and manage server backups. Download existing snapshots or restore when needed.
                </p>
            </MainPageHeader>

            {createModalVisible && (
                <Formik
                    onSubmit={submitBackup}
                    initialValues={{ name: '', ignored: '', isLocked: false }}
                    validationSchema={object().shape({
                        name: string().max(191),
                        ignored: string(),
                        isLocked: boolean(),
                    })}
                >
                    <ModalContent visible={createModalVisible} onDismissed={() => setCreateModalVisible(false)} />
                </Formik>
            )}

            {deleteAllModalVisible && (
                <Modal
                    visible={deleteAllModalVisible}
                    dismissable={!isDeletingAll}
                    onDismissed={() => {
                        if (!isDeletingAll) resetDeleteAllForm();
                    }}
                    title='Delete Backup Repository'
                >
                    <div className='w-full space-y-4'>
                        <div className='rounded-lg border border-red-500/30 bg-red-500/10 p-4 space-y-2'>
                            <p className='text-sm font-semibold text-red-300'>
                                This permanently destroys backup history.
                            </p>
                            <p className='text-sm text-zinc-300'>
                                If no backup is locked, Elytra will delete every backup for this server and purge this
                                server&apos;s local or S3 Rustic repository, including object versions, delete markers,
                                and incomplete uploads. Provider retention or Object Lock policies can block the purge.
                            </p>
                            <p className='text-sm text-zinc-300'>
                                The live game server files, startup settings, egg, image, and variables are not changed.
                                Locked backups must be unlocked first. There is no undo.
                            </p>
                        </div>

                        <div className='space-y-1.5'>
                            <label htmlFor='delete-all-confirm' className='block text-xs text-zinc-400'>
                                Type <code className='font-mono text-red-300'>{DELETE_ALL_CONFIRMATION_PHRASE}</code> to
                                confirm
                            </label>
                            <input
                                id='delete-all-confirm'
                                type='text'
                                autoComplete='off'
                                spellCheck={false}
                                autoFocus
                                className='w-full px-3 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 [--control-focus:var(--color-red-400)] font-mono'
                                value={deleteAllConfirm}
                                onChange={(event) => setDeleteAllConfirm(event.target.value)}
                                disabled={isDeletingAll}
                            />
                        </div>

                        <div className='space-y-1.5'>
                            <label htmlFor='delete-all-password' className='block text-xs text-zinc-400'>
                                Account password
                            </label>
                            <input
                                id='delete-all-password'
                                type='password'
                                autoComplete='current-password'
                                className='w-full px-3 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 [--control-focus:var(--color-red-400)]'
                                value={deleteAllPassword}
                                onChange={(event) => setDeleteAllPassword(event.target.value)}
                                disabled={isDeletingAll}
                            />
                        </div>

                        {hasTwoFactor && (
                            <div className='space-y-1.5'>
                                <label htmlFor='delete-all-totp' className='block text-xs text-zinc-400'>
                                    Two-factor authentication code
                                </label>
                                <input
                                    id='delete-all-totp'
                                    type='text'
                                    inputMode='numeric'
                                    autoComplete='one-time-code'
                                    maxLength={6}
                                    className='w-full px-3 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 [--control-focus:var(--color-red-400)] font-mono'
                                    value={deleteAllTotpCode}
                                    onChange={(event) =>
                                        setDeleteAllTotpCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                                    }
                                    disabled={isDeletingAll}
                                />
                            </div>
                        )}

                        <div className='flex justify-end gap-3 pb-6 pt-2'>
                            <ActionButton variant='secondary' onClick={resetDeleteAllForm} disabled={isDeletingAll}>
                                Cancel
                            </ActionButton>
                            <ActionButton
                                variant='danger'
                                onClick={handleDeleteAll}
                                disabled={
                                    isDeletingAll ||
                                    isHydratingDeleteAll ||
                                    !isDeleteAllConfirmationValid(deleteAllConfirm) ||
                                    deleteAllPassword === '' ||
                                    (hasTwoFactor && deleteAllTotpCode.length !== 6)
                                }
                            >
                                {isDeletingAll && <Spinner size='small' isWhite />}
                                {isDeletingAll ? 'Starting deletion…' : 'Delete Backup Repository'}
                            </ActionButton>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Bulk delete modal */}
            {bulkDeleteModalVisible && (
                <Modal
                    visible={bulkDeleteModalVisible}
                    onDismissed={() => {
                        setBulkDeleteModalVisible(false);
                        setBulkDeleteConfirm('');
                    }}
                    title={`Delete ${selectedBackups.size} backup${selectedBackups.size > 1 ? 's' : ''}`}
                >
                    <div className='w-full space-y-4'>
                        <p className='text-sm text-zinc-300'>
                            This permanently deletes{' '}
                            <span className='font-semibold text-zinc-100'>{selectedBackups.size}</span> backup
                            {selectedBackups.size > 1 ? 's' : ''} and their snapshots. There is no undo.
                        </p>

                        <div className='max-h-40 overflow-auto rounded-lg border border-[#ffffff12] bg-[#ffffff05]'>
                            <ul className='divide-y divide-[#ffffff08] text-sm text-zinc-200'>
                                {Array.from(selectedBackups).map((id) => {
                                    const target = backups.find((b) => b.uuid === id);
                                    return (
                                        <li key={id} className='px-3 py-1.5 font-mono truncate'>
                                            {target?.name || id}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>

                        <div className='space-y-1.5'>
                            <label htmlFor='bulk-confirm' className='block text-xs text-zinc-400'>
                                Type{' '}
                                <button
                                    type='button'
                                    onClick={copyBulkPhrase}
                                    title={bulkPhraseCopied ? 'Copied' : 'Click to copy'}
                                    className='inline-flex items-center gap-1.5 align-middle px-2 py-0.5 rounded-md border border-zinc-600 bg-[#ffffff0d] hover:bg-[#ffffff14] hover:border-zinc-400 transition-colors font-mono text-orange-300 text-xs cursor-pointer'
                                >
                                    <code>{BULK_DELETE_PHRASE}</code>
                                    {bulkPhraseCopied ? (
                                        <CopyCheck width={12} height={12} fill='currentColor' />
                                    ) : (
                                        <Copy width={12} height={12} fill='currentColor' className='opacity-60' />
                                    )}
                                </button>{' '}
                                to confirm
                            </label>
                            <input
                                id='bulk-confirm'
                                type='text'
                                autoComplete='off'
                                spellCheck={false}
                                autoFocus
                                className='w-full px-3 py-2 rounded-lg outline-hidden bg-[#ffffff17] text-sm border border-zinc-700 focus:border-brand font-mono'
                                value={bulkDeleteConfirm}
                                onChange={(e) => setBulkDeleteConfirm(e.target.value)}
                                disabled={isBulkDeleting}
                            />
                        </div>

                        <div className='flex justify-end gap-3 pb-6 pt-2'>
                            <ActionButton
                                variant='secondary'
                                onClick={() => {
                                    setBulkDeleteModalVisible(false);
                                    setBulkDeleteConfirm('');
                                }}
                                disabled={isBulkDeleting}
                            >
                                Cancel
                            </ActionButton>
                            <ActionButton
                                variant='danger'
                                onClick={handleBulkDelete}
                                disabled={isBulkDeleting || bulkDeleteConfirm.trim() !== BULK_DELETE_PHRASE}
                            >
                                {isBulkDeleting && <Spinner size='small' isWhite />}
                                {isBulkDeleting
                                    ? 'Deleting…'
                                    : `Delete ${selectedBackups.size} backup${selectedBackups.size > 1 ? 's' : ''}`}
                            </ActionButton>
                        </div>
                    </div>
                </Modal>
            )}

            {/* While the first SWR fetch is in flight, backups is [] but we
                don't yet know if that's the real state or just "haven't
                loaded yet" — rendering the empty state immediately would
                flash "No backups found" for a frame on every server that
                actually has backups. Show a spinner in that window
                instead. */}
            {isValidating && backups.length === 0 ? (
                <div className='flex items-center justify-center min-h-[60vh] py-12 px-4'>
                    <Spinner />
                </div>
            ) : backups.length === 0 ? (
                <TableEmptyState
                    icon={<ArrowDownToLine width={22} height={22} className='text-zinc-400' fill='currentColor' />}
                    title={backupLimit === 0 ? 'Backups unavailable' : 'No backups found'}
                    description={
                        backupLimit === 0
                            ? 'Backups cannot be created for this server.'
                            : 'Your server does not have any backups. Create one to get started.'
                    }
                />
            ) : (
                <>
                    <div className='border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
                        {/* Table header — desktop only; mobile rows self-label. */}
                        <div className='hidden md:flex items-center w-full px-4 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                            <div className='w-9 shrink-0 flex items-center'>
                                {selectableBackups.length > 0 && (
                                    <Checkbox
                                        checked={
                                            selectedBackups.size === selectableBackups.length &&
                                            selectableBackups.length > 0
                                        }
                                        onCheckedChange={toggleSelectAll}
                                        aria-label='Select all backups'
                                    />
                                )}
                            </div>
                            <div className='flex-1 min-w-0 pr-6'>Name</div>
                            <div className='w-32 pr-6'>Status</div>
                            <div className='w-28 pr-6 text-right'>Size</div>
                            <div className='w-52 pr-6 text-right'>Created</div>
                            <div className='w-20 text-right' aria-hidden />
                        </div>

                        {selectedBackups.size > 0 && (
                            <div className='flex items-center justify-between px-4 py-2 bg-[#ffffff05] border-b border-[#ffffff08]'>
                                <span className='text-xs text-zinc-300'>
                                    <span className='font-semibold text-zinc-100'>{selectedBackups.size}</span> selected
                                </span>
                                <div className='flex items-center gap-2'>
                                    <button
                                        type='button'
                                        onClick={clearSelection}
                                        className='text-xs text-zinc-400 hover:text-zinc-200 transition-colors px-2 py-1 cursor-pointer'
                                    >
                                        Clear
                                    </button>
                                    <Can action='backup.delete'>
                                        <ActionButton
                                            variant='danger'
                                            size='sm'
                                            onClick={() => setBulkDeleteModalVisible(true)}
                                            disabled={
                                                isBulkDeleting || isDeletingAll || isPruning || hasActiveOperation
                                            }
                                        >
                                            Delete {selectedBackups.size}
                                        </ActionButton>
                                    </Can>
                                </div>
                            </div>
                        )}

                        {backups.map((backup) => (
                            <BackupItemElytra
                                key={backup.uuid}
                                backup={backup}
                                isSelected={selectedBackups.has(backup.uuid)}
                                onToggleSelect={() => toggleBackupSelection(backup.uuid)}
                                isSelectable={selectableBackups.some((b) => b.uuid === backup.uuid)}
                                retryBackup={retryBackup}
                            />
                        ))}

                        <div className='flex flex-col md:flex-row items-start md:items-center justify-between gap-2 px-4 py-2.5 text-xs text-zinc-400 bg-[#0a0a0a] border-t border-[#ffffff08]'>
                            <div>
                                {backupLimit === null ? (
                                    <span>
                                        <span className='text-zinc-100 font-medium'>{backupCount}</span> backup
                                        {backupCount === 1 ? '' : 's'}
                                    </span>
                                ) : backupLimit === 0 ? (
                                    <span className='text-red-400'>Backups disabled</span>
                                ) : (
                                    <span>
                                        <span className='text-zinc-100 font-medium'>{backupCount}</span> of{' '}
                                        <span className='text-zinc-100 font-medium'>{backupLimit}</span> backups
                                    </span>
                                )}
                            </div>
                            {storage && (
                                <div
                                    className='cursor-help'
                                    title={`Repository: ${storage.repository_usage_mb?.toFixed(2) || 0}MB${
                                        backupStorageLimit
                                            ? ` · ${storage.available_mb?.toFixed(2) || 0}MB available`
                                            : ''
                                    }`}
                                >
                                    <span className='text-zinc-100 font-medium'>{formatStorage(storage.used_mb)}</span>{' '}
                                    {backupStorageLimit ? (
                                        <>
                                            of{' '}
                                            <span className='text-zinc-100 font-medium'>
                                                {formatStorage(backupStorageLimit)}
                                            </span>{' '}
                                            used
                                        </>
                                    ) : (
                                        'storage used'
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {pagination && pagination.currentPage && pagination.totalPages && pagination.totalPages > 1 && (
                        <Pagination data={{ items: backups, pagination }} onPageSelect={setPage}>
                            {() => null}
                        </Pagination>
                    )}
                </>
            )}
        </ServerContentBlock>
    );
};

const BackupContainerWrapper = () => {
    const [page, setPage] = useState<number>(1);
    const { mutate } = getServerBackups();
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const [liveProgress, setLiveProgress] = useState<
        Record<
            string,
            {
                status: string;
                progress: number;
                message: string;
                canRetry: boolean;
                lastUpdated: string;
                completed: boolean;
                isDeletion: boolean;
                backupName?: string;
            }
        >
    >({});

    // Hydrate in-flight jobs on mount so progress bars survive a reload.
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const http = (await import('@/api/http')).default;
                const activeStatuses = new Set(['pending', 'submitted', 'running']);
                const response = await http
                    .get(`/api/client/servers/elytra/${uuid}/jobs`, {
                        params: { active: true },
                    })
                    .catch(() => null);
                if (cancelled) return;

                // Skip jobs older than 1h — almost certainly orphaned.
                const staleAfterMs = 60 * 60 * 1000;
                const now = Date.now();
                setLiveProgress((prev) => {
                    const next = { ...prev };
                    const jobs = response?.data?.data;
                    if (Array.isArray(jobs)) {
                        for (const job of jobs) {
                            if (!activeStatuses.has(job?.status)) continue;
                            const submittedAt = job.submitted_at || job.created_at;
                            if (submittedAt) {
                                const ageMs = now - new Date(submittedAt).getTime();
                                if (Number.isFinite(ageMs) && ageMs > staleAfterMs) continue;
                            }
                            // Create jobs have no Backup row yet — fall back to top-level backup_uuid.
                            const backupUuid: string | undefined = job?.data?.backup?.uuid || job?.data?.backup_uuid;
                            if (!backupUuid) continue;
                            if (next[backupUuid]) continue;
                            const op = job?.data?.operation;
                            next[backupUuid] = {
                                status: job.status === 'running' ? 'running' : 'pending',
                                progress: job.progress || 0,
                                message: job.message || 'In progress…',
                                canRetry: false,
                                lastUpdated: job.submitted_at || job.created_at || new Date().toISOString(),
                                completed: false,
                                isDeletion: op === 'delete',
                                backupName: job?.data?.backup?.name || job?.data?.name,
                            };
                        }
                    }
                    return next;
                });
            } catch {
                // websocket will eventually fill in — no-op
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [uuid]);

    // Single websocket listener for the entire page
    const handleBackupStatus = useCallback(
        (rawData: any) => {
            let data;
            try {
                if (typeof rawData === 'string') {
                    data = JSON.parse(rawData);
                } else {
                    data = rawData;
                }
            } catch (error) {
                return;
            }

            // Prune is repo-wide so no backup_uuid; handle then bail.
            if (data?.operation === 'prune') {
                const pruneStatus = data?.status;
                if (pruneStatus === 'completed') {
                    completePrune(uuid);
                    mutate();
                    // Elytra's websocket can arrive just before its asynchronous
                    // completion callback commits the new repository state.
                    // Revalidate once more after that short race window.
                    window.setTimeout(() => mutate(), 1500);
                } else if (pruneStatus === 'failed') {
                    failPrune(uuid, data?.error || data?.message || 'Prune failed');
                }
                return;
            }

            const backup_uuid = data?.backup_uuid;
            if (!backup_uuid) {
                return;
            }

            const { status, progress, message, timestamp, operation, error: errorMsg, name } = data;

            const can_retry = status === 'failed' && operation === 'create';
            const last_updated_at = timestamp ? new Date(timestamp * 1000).toISOString() : new Date().toISOString();
            const isDeletionOperation = operation === 'delete' || data.deleted === true;

            setLiveProgress((prevProgress) => {
                const currentState = prevProgress[backup_uuid];
                const newProgress = progress || 0;
                const isCompleted = status === 'completed' && newProgress === 100;
                const displayMessage = errorMsg ? `${message || 'Operation failed'}: ${errorMsg}` : message || '';

                if (currentState?.completed && !isCompleted) {
                    return prevProgress;
                }

                if (
                    currentState &&
                    !isCompleted &&
                    currentState.lastUpdated >= last_updated_at &&
                    currentState.progress >= newProgress
                ) {
                    return prevProgress;
                }

                return {
                    ...prevProgress,
                    [backup_uuid]: {
                        status,
                        progress: newProgress,
                        message: displayMessage,
                        canRetry: can_retry || false,
                        lastUpdated: last_updated_at,
                        completed: isCompleted,
                        isDeletion: isDeletionOperation,
                        backupName: name || currentState?.backupName,
                    },
                };
            });

            if (status === 'completed' && progress === 100) {
                if (isDeletionOperation) {
                    completeDelete(backup_uuid);

                    // Optimistic update WITHOUT revalidation. The default mutate()
                    // queues a refetch, which races with the panel's processing
                    // of Elytra's HTTP completion callback — for the last backup
                    // in a bulk-delete the callback often arrives after the
                    // refetch, so the API still returns the row and overwrites
                    // the optimistic delete (the "ghost row" bug).
                    // SWR's background revalidation (focus/reconnect) keeps the
                    // cache eventually consistent.
                    mutate(
                        (currentData) => {
                            if (!currentData) return currentData;
                            return {
                                ...currentData,
                                items: currentData.items.filter((b) => b.uuid !== backup_uuid),
                                backupCount: Math.max(0, (currentData.backupCount || 0) - 1),
                            };
                        },
                        { revalidate: false },
                    );

                    // Remove from live progress immediately
                    setLiveProgress((prev) => {
                        const updated = { ...prev };
                        delete updated[backup_uuid];
                        return updated;
                    });
                } else {
                    // For new backups, wait for them to appear in the API
                    mutate();
                    const checkForBackup = async (attempts = 0) => {
                        if (attempts > 10) {
                            setLiveProgress((prev) => {
                                const updated = { ...prev };
                                delete updated[backup_uuid];
                                return updated;
                            });
                            return;
                        }

                        // Force fresh data
                        const currentBackups = await mutate();
                        const backupExists = currentBackups?.items?.some((b) => b.uuid === backup_uuid);

                        if (backupExists) {
                            setLiveProgress((prev) => {
                                const updated = { ...prev };
                                delete updated[backup_uuid];
                                return updated;
                            });
                        } else {
                            setTimeout(() => checkForBackup(attempts + 1), 1000);
                        }
                    };

                    setTimeout(() => checkForBackup(), 1000);
                }
            }
        },
        [mutate, uuid],
    );

    useWebsocketEvent(SocketEvent.BACKUP_STATUS, handleBackupStatus);

    return (
        <LiveProgressContext.Provider value={liveProgress}>
            <ServerBackupContext.Provider value={{ page, setPage }}>
                <BackupContainer />
            </ServerBackupContext.Provider>
        </LiveProgressContext.Provider>
    );
};

export default BackupContainerWrapper;

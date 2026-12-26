// Modified by Crabodactyl.
import {
    ChevronDown,
    ChevronUp,
    CircleQuestion,
    CloudArrowUpIn,
    Eye,
    PencilToLine,
    Power,
    Terminal,
    TrashBin,
} from '@gravity-ui/icons';
import { useState } from 'react';

import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import ConfirmationModal from '@/components/elements/ConfirmationModal';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import { Dialog } from '@/components/elements/dialog';
import TaskDetailsModal from '@/components/server/schedules/TaskDetailsModal';

import { httpErrorToHuman } from '@/api/http';
import deleteScheduleTask from '@/api/server/schedules/deleteScheduleTask';
import { Schedule, Task } from '@/api/server/schedules/getServerSchedules';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

interface Props {
    schedule: Schedule;
    task: Task;
    canReorder?: boolean;
    isFirst?: boolean;
    isLast?: boolean;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
}

const getActionDetails = (action: string): [string, any] => {
    switch (action) {
        case 'command':
            return ['Send Command', Terminal];
        case 'power':
            return ['Send Power Action', Power];
        case 'backup':
            return ['Create Backup', CloudArrowUpIn];
        default:
            return ['Unknown Action', CircleQuestion];
    }
};

const delayLabel = (task: Task): string => {
    if (task.sequenceId === 1) {
        return task.timeOffset > 0 ? `+${task.timeOffset}s after trigger` : 'Immediate';
    }
    return task.timeOffset > 0 ? `+${task.timeOffset}s after previous` : 'Chained';
};

const delayTooltip = (task: Task): string =>
    task.sequenceId === 1
        ? 'Delay applied after the schedule triggers (cron runs only — manual “Run Now” ignores this)'
        : 'Delay applied after the previous task in the chain';

const ScheduleTaskRow = ({
    schedule,
    task,
    canReorder = false,
    isFirst = false,
    isLast = false,
    onMoveUp,
    onMoveDown,
}: Props) => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const { clearFlashes, addError } = useFlash();
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [detailsVisible, setDetailsVisible] = useState(false);
    const appendSchedule = ServerContext.useStoreActions((actions) => actions.schedules.appendSchedule);

    const onConfirmDeletion = () => {
        setIsLoading(true);
        clearFlashes('schedules');
        deleteScheduleTask(uuid, schedule.id, task.id)
            .then(() =>
                appendSchedule({
                    ...schedule,
                    tasks: schedule.tasks.filter((t) => t.id !== task.id),
                }),
            )
            .catch((error) => {
                console.error(error);
                setIsLoading(false);
                addError({ message: httpErrorToHuman(error), key: 'schedules' });
            });
    };

    const [title, Icon] = getActionDetails(task.action);
    const payloadPreview = task.payload || '';

    return (
        <div className='flex min-w-0 flex-col @min-[56rem]/tasks:flex-row @min-[56rem]/tasks:items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-2 @min-[56rem]/tasks:gap-0 relative'>
            <SpinnerOverlay visible={isLoading} fixed size='large' />
            <TaskDetailsModal
                schedule={schedule}
                task={task}
                visible={isEditing}
                onModalDismissed={() => setIsEditing(false)}
            />
            <Dialog
                open={detailsVisible}
                onClose={() => setDetailsVisible(false)}
                title={`Task ${task.sequenceId} details`}
                hideCloseIcon
            >
                <dl className='mt-4 space-y-4 text-sm'>
                    <div>
                        <dt className='text-zinc-400'>Action</dt>
                        <dd className='mt-1 text-zinc-100'>{title}</dd>
                    </div>
                    <div>
                        <dt className='text-zinc-400'>{task.action === 'backup' ? 'Ignored files' : 'Payload'}</dt>
                        <dd className='mt-1 font-mono whitespace-pre-wrap break-all text-zinc-100'>
                            {payloadPreview || (task.action === 'backup' ? 'Use server backup exclusions' : 'None')}
                        </dd>
                    </div>
                    <div>
                        <dt className='text-zinc-400'>Delay</dt>
                        <dd className='mt-1 text-zinc-100'>{delayLabel(task)}</dd>
                        <dd className='mt-1 text-xs text-zinc-400'>{delayTooltip(task)}</dd>
                    </div>
                    <div>
                        <dt className='text-zinc-400'>On failure</dt>
                        <dd className='mt-1 text-zinc-100'>
                            {task.continueOnFailure ? 'Continue to the next task' : 'Stop the task chain'}
                        </dd>
                    </div>
                </dl>
                <Dialog.Footer>
                    <ActionButton variant='secondary' onClick={() => setDetailsVisible(false)}>
                        Close
                    </ActionButton>
                </Dialog.Footer>
            </Dialog>
            <ConfirmationModal
                title='Confirm task deletion'
                buttonText='Delete Task'
                onConfirmed={onConfirmDeletion}
                visible={confirmDelete}
                onModalDismissed={() => setConfirmDelete(false)}
            >
                Are you sure you want to delete this task? This action cannot be undone.
            </ConfirmationModal>

            {/* Action (icon + label) */}
            <div className='@min-[56rem]/tasks:w-52 @min-[56rem]/tasks:pr-4 flex items-center gap-3 shrink-0'>
                {canReorder && (
                    <Can action='schedule.update'>
                        <div className='shrink-0 flex flex-col justify-center -my-1'>
                            <button
                                type='button'
                                aria-label='Move task up'
                                title='Move up'
                                disabled={isFirst}
                                onClick={onMoveUp}
                                className='p-0.5 text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:hover:text-zinc-500 transition-colors cursor-pointer disabled:cursor-default'
                            >
                                <ChevronUp width={14} height={14} fill='currentColor' />
                            </button>
                            <button
                                type='button'
                                aria-label='Move task down'
                                title='Move down'
                                disabled={isLast}
                                onClick={onMoveDown}
                                className='p-0.5 text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:hover:text-zinc-500 transition-colors cursor-pointer disabled:cursor-default'
                            >
                                <ChevronDown width={14} height={14} fill='currentColor' />
                            </button>
                        </div>
                    </Can>
                )}
                <div className='shrink-0 w-7 h-7 rounded-md bg-[#ffffff09] flex items-center justify-center'>
                    <Icon width={14} height={14} fill='currentColor' className='text-zinc-300' />
                </div>
                <p className='text-sm font-medium text-zinc-100 truncate'>{title}</p>
            </div>

            {/* Payload */}
            <div
                className='flex-1 min-w-0 max-w-md pr-4 hidden @min-[56rem]/tasks:block font-mono text-xs text-zinc-400 truncate'
                title={task.payload}
            >
                {payloadPreview || <span className='text-zinc-600'>—</span>}
            </div>
            <div className='min-w-0 @min-[56rem]/tasks:hidden font-mono text-xs text-zinc-300 whitespace-pre-wrap break-all'>
                {payloadPreview || (task.action === 'backup' ? 'Use server backup exclusions' : 'No payload')}
            </div>
            <div className='flex flex-wrap items-center gap-2 @min-[56rem]/tasks:hidden text-xs text-zinc-400'>
                <span>{delayLabel(task)}</span>
                <span aria-hidden>·</span>
                <span>{task.continueOnFailure ? 'Continue on failure' : 'Stop on failure'}</span>
            </div>

            {/* Delay */}
            <div className='w-44 shrink-0 pr-4 hidden @min-[56rem]/tasks:flex justify-end'>
                <span
                    title={delayTooltip(task)}
                    className='inline-flex items-center text-[11px] px-2 py-0.5 rounded border border-zinc-500/30 bg-zinc-500/10 text-zinc-300 whitespace-nowrap'
                >
                    {delayLabel(task)}
                </span>
            </div>

            {/* On Failure */}
            <div className='w-32 shrink-0 pr-4 hidden @min-[56rem]/tasks:flex justify-end'>
                {task.continueOnFailure ? (
                    <span className='inline-flex items-center text-[11px] px-2 py-0.5 rounded border border-yellow-500/30 bg-yellow-500/10 text-yellow-300'>
                        Continue
                    </span>
                ) : (
                    <span className='inline-flex items-center text-[11px] px-2 py-0.5 rounded border border-[#ffffff10] bg-transparent text-zinc-500'>
                        Stops chain
                    </span>
                )}
            </div>

            {/* Actions */}
            <div className='shrink-0 flex items-center gap-2 @min-[56rem]/tasks:w-44 @min-[56rem]/tasks:justify-end @min-[56rem]/tasks:ml-auto'>
                <Can
                    action='schedule.update'
                    renderOnError={
                        <Can action='schedule.read'>
                            <ActionButton
                                variant='secondary'
                                size='sm'
                                onClick={() => setDetailsVisible(true)}
                                aria-label={`View details for task ${task.sequenceId}`}
                                className='flex items-center gap-1.5'
                            >
                                <Eye width={16} height={16} fill='currentColor' />
                                Details
                            </ActionButton>
                        </Can>
                    }
                >
                    <ActionButton
                        variant='secondary'
                        size='sm'
                        onClick={() => setIsEditing(true)}
                        aria-label='Edit scheduled task'
                        className='flex items-center gap-1.5'
                    >
                        <PencilToLine width={16} height={16} fill='currentColor' />
                        <span className='hidden sm:inline'>Edit</span>
                    </ActionButton>
                </Can>
                <Can action='schedule.update'>
                    <ActionButton
                        variant='danger'
                        size='sm'
                        onClick={() => setConfirmDelete(true)}
                        aria-label='Delete scheduled task'
                        className='flex items-center gap-1.5'
                    >
                        <TrashBin width={16} height={16} fill='currentColor' />
                        <span className='hidden sm:inline'>Delete</span>
                    </ActionButton>
                </Can>
            </div>
        </div>
    );
};

export default ScheduleTaskRow;

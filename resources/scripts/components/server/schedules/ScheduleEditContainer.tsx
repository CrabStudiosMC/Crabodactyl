// Modified by Crabodactyl.
import { ArrowLeft } from '@gravity-ui/icons';
import cronstrue from 'cronstrue';
import { format } from 'date-fns';
import { useCallback, useEffect, useMemo, useState } from 'react';
import isEqual from 'react-fast-compare';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import { SocketEvent } from '@/components/server/events';
import DeleteScheduleButton from '@/components/server/schedules/DeleteScheduleButton';
import EditScheduleModal from '@/components/server/schedules/EditScheduleModal';
import ScheduleRunsPanel from '@/components/server/schedules/ScheduleRunsPanel';
import ScheduleTaskRow from '@/components/server/schedules/ScheduleTaskRow';
import TaskDetailsModal from '@/components/server/schedules/TaskDetailsModal';

import getServerSchedule from '@/api/server/schedules/getServerSchedule';
import { Schedule } from '@/api/server/schedules/getServerSchedules';
import reorderScheduleTasks from '@/api/server/schedules/reorderScheduleTasks';
import triggerScheduleExecution from '@/api/server/schedules/triggerScheduleExecution';

import { downloadScheduleJson } from './scheduleExport';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';
import useWebsocketEvent from '@/plugins/useWebsocketEvent';

const CronBox = ({ title, value }: { title: string; value: string }) => (
    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl px-4 py-3 flex flex-col min-w-0'>
        <span className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>{title}</span>
        <span className='text-sm font-semibold text-zinc-100 mt-1 truncate' title={value}>
            {value}
        </span>
    </div>
);

const StatusPill = ({ schedule, processing }: { schedule: Schedule; processing: boolean }) => {
    if (processing || schedule.activeRun) {
        return (
            <span className='inline-flex items-center rounded-full px-2 py-px text-xs ml-4 uppercase border bg-blue-500/10 border-blue-500/20 text-blue-300'>
                Processing
            </span>
        );
    }
    return (
        <span
            className={`inline-flex items-center rounded-full px-2 py-px text-xs ml-4 uppercase border ${
                schedule.isActive
                    ? 'bg-green-500/10 border-green-500/20 text-green-300'
                    : 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400'
            }`}
        >
            {schedule.isActive ? 'Active' : 'Inactive'}
        </span>
    );
};

const ScheduleEditContainer = () => {
    const { id: scheduleId } = useParams<'id'>();
    const navigate = useNavigate();
    const { mutate } = useSWRConfig();

    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);

    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const [isLoading, setIsLoading] = useState(true);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showTaskModal, setShowTaskModal] = useState(false);
    const [runLoading, setRunLoading] = useState(false);

    const schedule = ServerContext.useStoreState(
        (st) => st.schedules.data.find((s) => s.id === Number(scheduleId)),
        isEqual,
    );

    const cronDescription = useMemo(() => {
        if (!schedule) return null;
        const expr = `${schedule.cron.minute} ${schedule.cron.hour} ${schedule.cron.dayOfMonth} ${schedule.cron.month} ${schedule.cron.dayOfWeek}`;
        try {
            return cronstrue.toString(expr, { use24HourTimeFormat: true });
        } catch {
            return null;
        }
    }, [schedule?.cron.minute, schedule?.cron.hour, schedule?.cron.dayOfMonth, schedule?.cron.month, schedule?.cron.dayOfWeek]);
    const appendSchedule = ServerContext.useStoreActions((actions) => actions.schedules.appendSchedule);

    useEffect(() => {
        if (schedule?.id === Number(scheduleId)) {
            setIsLoading(false);
            return;
        }
        clearFlashes('schedules');
        getServerSchedule(uuid, Number(scheduleId))
            .then((schedule) => appendSchedule(schedule))
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ error, key: 'schedules' });
            })
            .then(() => setIsLoading(false));
    }, [scheduleId]);

    const refreshSchedule = useCallback(() => {
        if (!schedule) return Promise.resolve();
        return getServerSchedule(uuid, schedule.id)
            .then((fresh) => appendSchedule(fresh))
            .catch(() => {});
    }, [uuid, schedule, appendSchedule]);

    // Poll the schedule itself every 2.5s while a run is active so the badge flips
    // back to Active when the run terminates.
    useSWR(schedule?.activeRun ? ['schedule-poll', uuid, schedule.id] : null, () => refreshSchedule(), {
        refreshInterval: 2500,
    });

    const onTriggerExecute = useCallback(() => {
        if (!schedule) return;
        clearFlashes('schedule');
        setRunLoading(true);
        triggerScheduleExecution(id, schedule.id)
            .then(() => {
                mutate((key) => Array.isArray(key) && key[0] === uuid && key[1] === schedule.id && key[2] === 'runs');
                return refreshSchedule();
            })
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ error, key: 'schedules' });
            })
            .then(() => setRunLoading(false));
    }, [schedule, id, uuid, mutate, clearFlashes, clearAndAddHttpError, refreshSchedule]);

    // Forward-friendly: if the WS event ever lands, refresh on receipt.
    useWebsocketEvent(SocketEvent.SCHEDULE_RUN_UPDATED, (raw: string) => {
        let parsed: any;
        try {
            parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch {
            return;
        }
        if (!schedule || parsed?.schedule_id !== schedule.id) return;
        refreshSchedule();
        mutate((key) => Array.isArray(key) && key[0] === uuid && key[1] === schedule.id && key[2] === 'runs');
    });

    const moveTask = useCallback(
        (taskId: number, direction: 'up' | 'down') => {
            if (!schedule) return;

            const ordered = [...schedule.tasks].sort((a, b) => a.sequenceId - b.sequenceId);
            const index = ordered.findIndex((t) => t.id === taskId);
            const target = direction === 'up' ? index - 1 : index + 1;
            if (index < 0 || target < 0 || target >= ordered.length) return;

            [ordered[index], ordered[target]] = [ordered[target], ordered[index]];

            // Re-number the sequence ids (1-based) to match the new ordering.
            const reordered = ordered.map((t, i) => ({ ...t, sequenceId: i + 1 }));
            const previous = schedule;

            clearFlashes('schedules');
            appendSchedule({ ...schedule, tasks: reordered });

            reorderScheduleTasks(
                uuid,
                schedule.id,
                reordered.map((t) => t.id),
            ).catch((error) => {
                console.error(error);
                // Revert the optimistic update on failure.
                appendSchedule(previous);
                clearAndAddHttpError({ error, key: 'schedules' });
            });
        },
        [schedule, uuid, appendSchedule, clearFlashes, clearAndAddHttpError],
    );

    const toggleEditModal = useCallback(() => setShowEditModal((s) => !s), []);

    return (
        <ServerContentBlock title={'Schedules'}>
            <FlashMessageRender byKey={'schedules'} />
            <MainPageHeader
                direction='column'
                title={'Schedules'}
                titleChildren={
                    <Link
                        to={`/server/${id}/schedules`}
                        className='inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-100 transition-colors'
                    >
                        <ArrowLeft width={14} height={14} fill='currentColor' />
                        Back to schedules
                    </Link>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Automate server tasks with scheduled commands. Create recurring tasks to manage your server, run
                    backups, or execute custom commands.
                </p>
            </MainPageHeader>
            {!schedule || isLoading ? (
                <Spinner size={'large'} centered />
            ) : (
                <div className={`rounded-sm shadow-sm flex flex-col gap-6`}>
                    <div
                        className={`bg-[#ffffff09] border-[1px] border-[#ffffff11] flex items-center place-content-between flex-col md:flex-row gap-6 p-6 rounded-2xl overflow-hidden`}
                    >
                        <div className={`flex-none self-start`}>
                            <h3 className={`flex items-center text-neutral-100 text-2xl`}>
                                {schedule.name}
                                <StatusPill schedule={schedule} processing={runLoading} />
                            </h3>
                            <div className='mt-3 flex flex-wrap items-start gap-x-6 gap-y-2'>
                                <div className='flex flex-col'>
                                    <span className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
                                        Last run
                                    </span>
                                    <span className='text-sm text-zinc-200 mt-0.5'>
                                        {schedule.lastRunAt
                                            ? format(schedule.lastRunAt, "MMM do 'at' h:mma")
                                            : 'Never'}
                                    </span>
                                </div>
                                <div className='flex flex-col'>
                                    <span className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>
                                        Next run
                                    </span>
                                    <span className='text-sm text-zinc-200 mt-0.5'>
                                        {schedule.nextRunAt
                                            ? format(schedule.nextRunAt, "MMM do 'at' h:mma")
                                            : '—'}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div className={`flex gap-2 flex-col md:flex-row md:min-w-0 min-w-full`}>
                            <ActionButton
                                variant='secondary'
                                onClick={() => downloadScheduleJson(schedule)}
                                className={'flex-1 min-w-max'}
                            >
                                Export
                            </ActionButton>
                            <Can action={'schedule.update'}>
                                <ActionButton
                                    variant='secondary'
                                    onClick={toggleEditModal}
                                    className={'flex-1 min-w-max'}
                                >
                                    Edit
                                </ActionButton>
                                {schedule.tasks.length > 0 && (
                                    <ActionButton
                                        variant='primary'
                                        className={'flex-1 min-w-max'}
                                        disabled={schedule.activeRun !== null || runLoading}
                                        onClick={onTriggerExecute}
                                    >
                                        {runLoading && <Spinner size='small' />}
                                        {runLoading ? 'Starting…' : 'Run Now'}
                                    </ActionButton>
                                )}
                            </Can>
                        </div>
                    </div>
                    <div className={`grid grid-cols-3 sm:grid-cols-6 gap-3`}>
                        <CronBox title={'Minute'} value={schedule.cron.minute} />
                        <CronBox title={'Hour'} value={schedule.cron.hour} />
                        <CronBox title={'Day (Month)'} value={schedule.cron.dayOfMonth} />
                        <CronBox title={'Month'} value={schedule.cron.month} />
                        <CronBox title={'Day (Week)'} value={schedule.cron.dayOfWeek} />
                        <CronBox title={'Schedule'} value={cronDescription ?? 'Invalid cron'} />
                    </div>
                    <div className='grid grid-cols-1 md:grid-cols-3 gap-6'>
                        <div className='md:col-span-2 bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl shadow-sm'>
                            <div className='flex items-center justify-between gap-3 px-5 py-2.5 border-b border-[#ffffff08]'>
                                <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Tasks</h3>
                                <Can action={'schedule.update'}>
                                    <ActionButton variant='primary' size='sm' onClick={() => setShowTaskModal(true)}>
                                        New Task
                                    </ActionButton>
                                </Can>
                            </div>
                            {schedule.tasks.length > 0 ? (
                                <div>
                                    {/* Table header — desktop only */}
                                    <div className='hidden md:flex items-center px-4 py-1 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                                        <div className='w-52 pr-4 flex items-center gap-3'>
                                            {/* phantom matching the row's icon — keeps "Action" label aligned with the action title in each row */}
                                            <div className='w-7 h-7 shrink-0' aria-hidden />
                                            <span>Action</span>
                                        </div>
                                        <div className='flex-1 min-w-0 max-w-md pr-4'>Payload</div>
                                        <div className='w-44 pr-4 hidden lg:block text-right'>Delay</div>
                                        <div className='w-32 pr-4 hidden lg:block text-right'>On Failure</div>
                                        {/* spacer matching the row's action buttons — ml-auto keeps it pinned right */}
                                        <div className='w-[148px] ml-auto' aria-hidden />
                                    </div>
                                    {[...schedule.tasks]
                                        .sort((a, b) =>
                                            a.sequenceId === b.sequenceId ? 0 : a.sequenceId > b.sequenceId ? 1 : -1,
                                        )
                                        .map((task, index, arr) => (
                                            <ScheduleTaskRow
                                                key={`${schedule.id}_${task.id}`}
                                                task={task}
                                                schedule={schedule}
                                                canReorder={arr.length > 1}
                                                isFirst={index === 0}
                                                isLast={index === arr.length - 1}
                                                onMoveUp={() => moveTask(task.id, 'up')}
                                                onMoveDown={() => moveTask(task.id, 'down')}
                                            />
                                        ))}
                                </div>
                            ) : (
                                <div className='px-6 py-10 text-center'>
                                    <p className='text-sm text-zinc-400'>
                                        This schedule has no tasks. Add one to make it do something.
                                    </p>
                                </div>
                            )}
                        </div>
                        <div className='md:col-span-1'>
                            <ScheduleRunsPanel
                                uuid={uuid}
                                scheduleId={schedule.id}
                                hasActiveRun={schedule.activeRun !== null}
                            />
                        </div>
                    </div>
                    <EditScheduleModal visible={showEditModal} schedule={schedule} onModalDismissed={toggleEditModal} />
                    <div className={`gap-3 flex sm:justify-end`}>
                        <Can action={'schedule.delete'}>
                            <DeleteScheduleButton
                                scheduleId={schedule.id}
                                onDeleted={() => navigate(`/server/${id}/schedules`)}
                            />
                        </Can>
                    </div>
                    <TaskDetailsModal
                        schedule={schedule}
                        visible={showTaskModal}
                        onModalDismissed={() => setShowTaskModal(false)}
                    />
                </div>
            )}
        </ServerContentBlock>
    );
};

export default ScheduleEditContainer;

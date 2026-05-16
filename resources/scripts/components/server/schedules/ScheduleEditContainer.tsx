// Modified by Crabodactyl.
import { ArrowLeft } from '@gravity-ui/icons';
import { format } from 'date-fns';
import { useCallback, useEffect, useState } from 'react';
import isEqual from 'react-fast-compare';
import { Link, useNavigate, useParams } from 'react-router-dom';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import ItemContainer from '@/components/elements/ItemContainer';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import DeleteScheduleButton from '@/components/server/schedules/DeleteScheduleButton';
import EditScheduleModal from '@/components/server/schedules/EditScheduleModal';
import ScheduleTaskRow from '@/components/server/schedules/ScheduleTaskRow';
import TaskDetailsModal from '@/components/server/schedules/TaskDetailsModal';

import getServerSchedule from '@/api/server/schedules/getServerSchedule';
import triggerScheduleExecution from '@/api/server/schedules/triggerScheduleExecution';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

const CronBox = ({ title, value }: { title: string; value: string }) => (
    <ItemContainer title={title} description={value} />
);

const ActivePill = ({ active }: { active: boolean }) => (
    <span
        className={`inline-flex items-center rounded-full px-2 py-px text-xs ml-4 uppercase border ${
            active
                ? 'bg-green-500/10 border-green-500/20 text-green-300'
                : 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400'
        }`}
    >
        {active ? 'Active' : 'Inactive'}
    </span>
);

const ScheduleEditContainer = () => {
    const { id: scheduleId } = useParams<'id'>();
    const navigate = useNavigate();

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

    const toggleEditModal = useCallback(() => {
        setShowEditModal((s) => !s);
    }, []);

    const onTriggerExecute = useCallback(() => {
        clearFlashes('schedule');
        setRunLoading(true);
        triggerScheduleExecution(id, schedule!.id)
            .then(() => {
                setRunLoading(false);
                appendSchedule({ ...schedule!, isProcessing: true });
            })
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ error, key: 'schedules' });
            })
            .then(() => setRunLoading(false));
    }, [schedule, id, clearFlashes, clearAndAddHttpError, appendSchedule]);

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
                                {schedule.isProcessing ? (
                                    <span className='inline-flex items-center rounded-full px-2 py-px text-xs ml-4 uppercase border bg-blue-500/10 border-blue-500/20 text-blue-300'>
                                        Processing
                                    </span>
                                ) : (
                                    <ActivePill active={schedule.isActive} />
                                )}
                            </h3>
                            <p className={`mt-1 text-sm`}>
                                <strong>Last run at:&nbsp;</strong>
                                {schedule.lastRunAt ? (
                                    format(schedule.lastRunAt, "MMM do 'at' h:mma")
                                ) : (
                                    <span>N/A</span>
                                )}

                                <span className={`ml-4 pl-4 border-l-4 border-neutral-600 py-px hidden sm:inline`} />
                                <br className={`sm:hidden`} />

                                <strong>Next run at:&nbsp;</strong>
                                {schedule.nextRunAt ? (
                                    format(schedule.nextRunAt, "MMM do 'at' h:mma")
                                ) : (
                                    <span>N/A</span>
                                )}
                            </p>
                        </div>
                        <div className={`flex gap-2 flex-col md:flex-row md:min-w-0 min-w-full`}>
                            <Can action={'schedule.update'}>
                                <ActionButton
                                    variant='secondary'
                                    onClick={toggleEditModal}
                                    className={'flex-1 min-w-max'}
                                >
                                    Edit
                                </ActionButton>
                            </Can>
                        </div>
                    </div>
                    <div className={`grid grid-cols-3 sm:grid-cols-5 gap-4`}>
                        <CronBox title={'Minute'} value={schedule.cron.minute} />
                        <CronBox title={'Hour'} value={schedule.cron.hour} />
                        <CronBox title={'Day (Month)'} value={schedule.cron.dayOfMonth} />
                        <CronBox title={'Month'} value={schedule.cron.month} />
                        <CronBox title={'Day (Week)'} value={schedule.cron.dayOfWeek} />
                    </div>
                    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl shadow-sm'>
                        <div className='flex items-center justify-between gap-3 px-6 py-4 border-b border-[#ffffff08]'>
                            <h3 className='text-xl font-extrabold tracking-tight text-zinc-100'>Tasks</h3>
                            <Can action={'schedule.update'}>
                                <div className='flex items-center gap-2'>
                                    {schedule.tasks.length > 0 && (
                                        <ActionButton
                                            variant='secondary'
                                            disabled={schedule.isProcessing || runLoading}
                                            onClick={onTriggerExecute}
                                        >
                                            {runLoading && <Spinner size='small' />}
                                            {runLoading ? 'Starting…' : 'Run Now'}
                                        </ActionButton>
                                    )}
                                    <ActionButton variant='primary' onClick={() => setShowTaskModal(true)}>
                                        New Task
                                    </ActionButton>
                                </div>
                            </Can>
                        </div>
                        {schedule.tasks.length > 0 ? (
                            <div className='p-4 space-y-2'>
                                {schedule.tasks
                                    .sort((a, b) =>
                                        a.sequenceId === b.sequenceId ? 0 : a.sequenceId > b.sequenceId ? 1 : -1,
                                    )
                                    .map((task) => (
                                        <ScheduleTaskRow
                                            key={`${schedule.id}_${task.id}`}
                                            task={task}
                                            schedule={schedule}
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

// Modified by Crabodactyl.
import { Calendar } from '@gravity-ui/icons';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import TableEmptyState from '@/components/elements/TableEmptyState';
import EditScheduleModal from '@/components/server/schedules/EditScheduleModal';
import ImportScheduleModal from '@/components/server/schedules/ImportScheduleModal';
import ScheduleRow from '@/components/server/schedules/ScheduleRow';

import { httpErrorToHuman } from '@/api/http';
import getServerSchedules from '@/api/server/schedules/getServerSchedules';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

function ScheduleContainer() {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const { clearFlashes, addError } = useFlash();
    const [loading, setLoading] = useState(true);
    const [visible, setVisible] = useState(false);
    const [importVisible, setImportVisible] = useState(false);

    const schedules = ServerContext.useStoreState((state) => state.schedules.data);
    const setSchedules = ServerContext.useStoreActions((actions) => actions.schedules.setSchedules);

    useEffect(() => {
        clearFlashes('schedules');
        setLoading(true);

        getServerSchedules(uuid)
            .then((schedules) => setSchedules(schedules))
            .catch((error) => {
                addError({ message: httpErrorToHuman(error), key: 'schedules' });
                console.error(error);
            })
            .then(() => setLoading(false));
    }, [uuid]);

    return (
        <ServerContentBlock title={'Schedules'}>
            <FlashMessageRender byKey={'schedules'} />
            <MainPageHeader
                direction='column'
                title={'Schedules'}
                titleChildren={
                    <Can action={'schedule.create'}>
                        <div className='flex items-center gap-2'>
                            <ActionButton variant='secondary' onClick={() => setImportVisible(true)}>
                                Import
                            </ActionButton>
                            <ActionButton variant='primary' onClick={() => setVisible(true)}>
                                New Schedule
                            </ActionButton>
                        </div>
                    </Can>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Automate server tasks with scheduled commands. Create recurring tasks to manage your server, run
                    backups, or execute custom commands.
                </p>
            </MainPageHeader>
            <Can action={'schedule.create'}>
                <EditScheduleModal visible={visible} onModalDismissed={() => setVisible(false)} />
                <ImportScheduleModal visible={importVisible} onDismissed={() => setImportVisible(false)} uuid={uuid} />
            </Can>
            {!schedules.length && loading ? null : schedules.length === 0 ? (
                <TableEmptyState
                    icon={<Calendar width={22} height={22} className='text-zinc-400' fill='currentColor' />}
                    title='No schedules found'
                    description='Your server does not have any scheduled tasks. Create one to automate server management.'
                />
            ) : (
                <div
                    data-pyro-schedules
                    className='border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'
                >
                    {/* Table header — desktop only */}
                    <div className='hidden md:flex items-center px-4 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                        <div className='flex-1 pr-4'>Name</div>
                        <div className='w-44 pr-4 text-right'>Schedule</div>
                        <div className='w-40 pr-4 hidden lg:block text-right'>Last run</div>
                        <div className='w-40 pr-4 hidden lg:block text-right'>Next run</div>
                        <div className='w-24 text-right'>Status</div>
                    </div>
                    {schedules.map((schedule) => (
                        <NavLink key={schedule.id} to={`${schedule.id}`} end className='block'>
                            <ScheduleRow schedule={schedule} />
                        </NavLink>
                    ))}
                </div>
            )}
        </ServerContentBlock>
    );
}

export default ScheduleContainer;

// Modified by Crabodactyl.
import { Person, Plus } from '@gravity-ui/icons';
import { Actions, useStoreActions, useStoreState } from 'easy-peasy';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import UserRow from '@/components/server/users/UserRow';

import { httpErrorToHuman } from '@/api/http';
import getServerSubusers from '@/api/server/users/getServerSubusers';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

const UsersContainer = () => {
    const [loading, setLoading] = useState(true);
    const navigate = useNavigate();

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const serverId = ServerContext.useStoreState((state) => state.server.data!.id);
    const subusers = ServerContext.useStoreState((state) => state.subusers.data);
    const setSubusers = ServerContext.useStoreActions((actions) => actions.subusers.setSubusers);

    const permissions = useStoreState((state: ApplicationStore) => state.permissions.data);
    const getPermissions = useStoreActions((actions: Actions<ApplicationStore>) => actions.permissions.getPermissions);
    const { addError, clearFlashes } = useStoreActions((actions: Actions<ApplicationStore>) => actions.flashes);

    useEffect(() => {
        clearFlashes('users');
        getServerSubusers(uuid)
            .then((subusers) => {
                setSubusers(subusers);
                setLoading(false);
            })
            .catch((error) => {
                console.error(error);
                addError({ key: 'users', message: httpErrorToHuman(error) });
            });
    }, []);

    useEffect(() => {
        getPermissions().catch((error) => {
            addError({ key: 'users', message: httpErrorToHuman(error) });
            console.error(error);
        });
    }, []);

    const isLoading = !subusers.length && (loading || !Object.keys(permissions).length);

    return (
        <ServerContentBlock title={'Users'}>
            <FlashMessageRender byKey={'users'} />
            <MainPageHeader
                direction='column'
                title={'Users'}
                titleChildren={
                    <Can action={'user.create'}>
                        <ActionButton
                            variant='primary'
                            onClick={() => navigate(`/server/${serverId}/users/new`)}
                            className='flex items-center gap-2'
                        >
                            <Plus width={16} height={16} fill='currentColor' />
                            New User
                        </ActionButton>
                    </Can>
                }
            >
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Grant scoped access to your server. Subusers see only the permissions you grant them.
                </p>
            </MainPageHeader>

            {isLoading ? (
                <div className='flex items-center justify-center py-12'>
                    <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-brand'></div>
                </div>
            ) : !subusers.length ? (
                <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl py-16 px-6 text-center'>
                    <div className='w-12 h-12 mx-auto mb-3 rounded-full bg-[#ffffff11] flex items-center justify-center'>
                        <Person width={20} height={20} fill='currentColor' className='text-zinc-400' />
                    </div>
                    <h3 className='text-base font-semibold text-zinc-100'>No subusers yet</h3>
                    <p className='text-sm text-zinc-400 mt-1 max-w-sm mx-auto'>
                        Invite teammates to help manage this server. They&apos;ll only see what you explicitly allow.
                    </p>
                </div>
            ) : (
                <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm overflow-hidden'>
                    <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                        <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Subusers</h3>
                        <span className='shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border border-[#ffffff12] bg-[#ffffff05] text-zinc-400'>
                            {subusers.length} {subusers.length === 1 ? 'user' : 'users'}
                        </span>
                    </div>
                    {subusers.map((subuser) => (
                        <UserRow key={subuser.uuid} subuser={subuser} />
                    ))}
                </div>
            )}
        </ServerContentBlock>
    );
};

export default UsersContainer;

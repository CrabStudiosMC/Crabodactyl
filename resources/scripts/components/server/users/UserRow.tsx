// Modified by Crabodactyl.
import { Pencil } from '@gravity-ui/icons';
import { useStoreState } from 'easy-peasy';
import { useNavigate } from 'react-router-dom';

import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import UserAvatar from '@/components/elements/UserAvatar';
import RemoveSubuserButton from '@/components/server/users/RemoveSubuserButton';

import { ServerContext } from '@/state/server';
import { Subuser } from '@/state/server/subusers';

interface Props {
    subuser: Subuser;
}

const UserRow = ({ subuser }: Props) => {
    const currentUserUuid = useStoreState((state) => state.user!.data!.uuid);
    const navigate = useNavigate();
    const serverId = ServerContext.useStoreState((state) => state.server.data!.id);
    const isSelf = subuser.uuid === currentUserUuid;
    const permissionCount = subuser.permissions.filter((p) => p !== 'websocket.connect').length;

    return (
        <div className='flex items-center px-4 py-3 border-b border-[#ffffff08] last:border-b-0 hover:bg-[#ffffff04] transition-colors gap-3'>
            <UserAvatar username={subuser.username} size={36} shape='rounded' className='shrink-0' />

            <div className='flex-1 min-w-0 pr-3'>
                <p className='text-sm font-medium text-zinc-100 truncate'>{subuser.username || subuser.email}</p>
                <p className='text-xs text-zinc-500 truncate'>{subuser.email}</p>
            </div>

            <div className='hidden sm:flex items-center gap-2 shrink-0 pr-3'>
                {isSelf && (
                    <span className='inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border bg-brand/10 border-brand/30 text-brand'>
                        You
                    </span>
                )}
                <span
                    className={`inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border ${
                        subuser.twoFactorEnabled
                            ? 'bg-green-500/10 border-green-500/20 text-green-300'
                            : 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400'
                    }`}
                >
                    {subuser.twoFactorEnabled ? '2FA on' : '2FA off'}
                </span>
            </div>

            <div className='hidden md:block w-28 text-right pr-3'>
                <p className='text-sm font-semibold text-zinc-100'>{permissionCount}</p>
                <p className='text-[10px] uppercase tracking-wide text-zinc-500'>permissions</p>
            </div>

            {!isSelf && (
                <div className='flex items-center gap-2 shrink-0'>
                    <Can action='user.update'>
                        <ActionButton
                            variant='secondary'
                            size='sm'
                            onClick={() => navigate(`/server/${serverId}/users/${subuser.uuid}/edit`)}
                            aria-label='Edit subuser'
                            className='flex items-center gap-1.5'
                        >
                            <Pencil width={14} height={14} fill='currentColor' />
                            <span className='hidden sm:inline'>Edit</span>
                        </ActionButton>
                    </Can>
                    <Can action='user.delete'>
                        <RemoveSubuserButton subuser={subuser} />
                    </Can>
                </div>
            )}
        </div>
    );
};

export default UserRow;

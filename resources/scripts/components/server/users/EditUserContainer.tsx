// Modified by Crabodactyl.
import { ArrowLeft, Person } from '@gravity-ui/icons';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import UserAvatar from '@/components/elements/UserAvatar';
import UserFormComponent from '@/components/server/users/UserFormComponent';

import { ServerContext } from '@/state/server';
import { Subuser } from '@/state/server/subusers';

const EditUserContainer = () => {
    const navigate = useNavigate();
    const { id } = useParams<{ id: string }>();
    const [isSubmitting, setIsSubmitting] = useState(false);

    const serverId = ServerContext.useStoreState((state) => state.server.data!.id);
    const subusers = ServerContext.useStoreState((state) => state.subusers.data);

    const subuser = subusers.find((s: Subuser) => s.uuid === id);

    useEffect(() => {
        if (!subuser && subusers.length > 0) {
            navigate(`/server/${serverId}/users`);
        }
    }, [subuser, subusers, navigate, serverId]);

    const backToList = () => navigate(`/server/${serverId}/users`);

    const backLink = (
        <Link
            to={`/server/${serverId}/users`}
            className='inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-100 transition-colors'
        >
            <ArrowLeft width={14} height={14} fill='currentColor' />
            Back to users
        </Link>
    );

    if (!subuser && subusers.length === 0) {
        return (
            <ServerContentBlock title={'Edit User'}>
                <MainPageHeader direction='column' title={'Users'} titleChildren={backLink} />
                <div className='flex items-center justify-center py-12'>
                    <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-brand'></div>
                </div>
            </ServerContentBlock>
        );
    }

    if (!subuser) {
        return (
            <ServerContentBlock title={'Edit User'}>
                <MainPageHeader direction='column' title={'Users'} titleChildren={backLink} />
                <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl py-16 px-6 text-center'>
                    <div className='w-12 h-12 mx-auto mb-3 rounded-full bg-[#ffffff11] flex items-center justify-center'>
                        <Person width={20} height={20} fill='currentColor' className='text-zinc-400' />
                    </div>
                    <h3 className='text-base font-semibold text-zinc-100'>User not found</h3>
                    <p className='text-sm text-zinc-400 mt-1 max-w-sm mx-auto'>
                        The user you&apos;re trying to edit could not be found.
                    </p>
                </div>
            </ServerContentBlock>
        );
    }

    return (
        <ServerContentBlock title={'Edit User'}>
            <MainPageHeader direction='column' title={'Users'} titleChildren={backLink} />

            <div className='flex flex-col gap-6'>
                {/* User identity banner */}
                <div className='bg-[#ffffff09] border border-[#ffffff11] rounded-2xl p-5 flex items-center gap-4'>
                    <UserAvatar username={subuser.username} size={56} shape='rounded' className='shrink-0' />
                    <div className='min-w-0 flex-1'>
                        <p className='text-lg font-semibold text-zinc-100 truncate'>
                            {subuser.username || subuser.email}
                        </p>
                        <p className='text-sm text-zinc-400 truncate'>{subuser.email}</p>
                    </div>
                    <span
                        className={`shrink-0 inline-flex items-center text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded border ${
                            subuser.twoFactorEnabled
                                ? 'bg-green-500/10 border-green-500/20 text-green-300'
                                : 'bg-zinc-500/10 border-zinc-500/20 text-zinc-400'
                        }`}
                    >
                        {subuser.twoFactorEnabled ? '2FA on' : '2FA off'}
                    </span>
                </div>

                <UserFormComponent
                    subuser={subuser}
                    onSuccess={backToList}
                    onCancel={backToList}
                    flashKey='user:edit'
                    isSubmitting={isSubmitting}
                    setIsSubmitting={setIsSubmitting}
                />
            </div>
        </ServerContentBlock>
    );
};

export default EditUserContainer;

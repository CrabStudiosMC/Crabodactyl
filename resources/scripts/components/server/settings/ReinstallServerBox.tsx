// Modified by Crabodactyl.
import { Actions, useStoreActions } from 'easy-peasy';
import { useEffect, useState } from 'react';

import ActionButton from '@/components/elements/ActionButton';
import { Dialog } from '@/components/elements/dialog';

import { httpErrorToHuman } from '@/api/http';
import reinstallServer from '@/api/server/reinstallServer';

import { ApplicationStore } from '@/state';
import { ServerContext } from '@/state/server';

const ReinstallServerBox = () => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const [modalVisible, setModalVisible] = useState(false);
    const [loading, setLoading] = useState(false);
    const { addFlash, clearFlashes } = useStoreActions((actions: Actions<ApplicationStore>) => actions.flashes);

    const reinstall = () => {
        setLoading(true);
        clearFlashes('settings');
        reinstallServer(uuid)
            .then(() =>
                addFlash({
                    key: 'settings',
                    type: 'success',
                    message: 'Your server has begun the reinstallation process.',
                }),
            )
            .catch((error) => {
                console.error(error);
                addFlash({ key: 'settings', type: 'error', message: httpErrorToHuman(error) });
            })
            .then(() => {
                setLoading(false);
                setModalVisible(false);
            });
    };

    useEffect(() => {
        clearFlashes();
    }, []);

    return (
        <div className='bg-gradient-to-b from-red-500/[0.04] to-red-500/[0.02] border border-red-500/20 rounded-xl shadow-sm'>
            <Dialog.Confirm
                open={modalVisible}
                title={'Confirm server reinstallation'}
                confirm={'Yes, reinstall server'}
                onClose={() => setModalVisible(false)}
                onConfirmed={reinstall}
                loading={loading}
            >
                Your server will be stopped and some files may be deleted or modified during this process, are you sure
                you wish to continue?
            </Dialog.Confirm>
            <div className='flex items-center justify-between gap-3 px-5 py-3 min-h-[52px] border-b border-red-500/15'>
                <h3 className='text-base font-semibold tracking-tight text-red-200'>Danger Zone</h3>
            </div>
            <div className='px-5 py-5 flex flex-col sm:flex-row sm:items-center gap-4'>
                <div className='flex-1 min-w-0'>
                    <p className='text-sm font-medium text-zinc-100'>Reinstall server</p>
                    <p className='text-xs text-zinc-400 mt-1 leading-relaxed'>
                        Stops the server and re-runs the egg&apos;s install script.{' '}
                        <span className='text-red-300'>
                            Files may be deleted or overwritten — back up first.
                        </span>
                    </p>
                </div>
                <ActionButton variant='danger' onClick={() => setModalVisible(true)} className='shrink-0'>
                    Reinstall server
                </ActionButton>
            </div>
        </div>
    );
};

export default ReinstallServerBox;

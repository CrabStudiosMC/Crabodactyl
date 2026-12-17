// Modified by Crabodactyl.
import { useStoreState } from 'easy-peasy';
import { toast } from 'sonner';
import useSWR, { mutate } from 'swr';

import { SocketEvent } from '@/components/server/events';

import getServers from '@/api/getServers';

import { ServerContext } from '@/state/server';

import { getDirectorySwrKey } from '@/plugins/useFileManagerSwr';
import useWebsocketEvent from '@/plugins/useWebsocketEvent';

const InstallListener = () => {
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const restoring = ServerContext.useStoreState((state) => state.server.data?.status === 'restoring_backup');
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const getServer = ServerContext.useStoreActions((actions) => actions.server.getServer);
    const setServerFromState = ServerContext.useStoreActions((actions) => actions.server.setServerFromState);

    // Elytra can finish before the panel commits the restore callback. Server-scoped requests
    // are locked until then, so check the panel summary even if the socket event is missed.
    const { mutate: checkRestore } = useSWR(
        restoring ? ['restore-status', uuid] : null,
        async () => {
            const { items } = await getServers({
                query: uuid,
                view: 'summary',
                type: rootAdmin ? 'admin-all' : undefined,
            });
            const server = items.find((item) => item.uuid === uuid);
            if (!server) throw new Error('Server unavailable');

            return server;
        },
        {
            refreshInterval: 3000,
            onError: () => toast.error('Could not check restore status. Retrying…', { id: `restore-status:${uuid}` }),
            onSuccess: ({ status, isTransferring, isNodeUnderMaintenance }) => {
                if (status === 'restoring_backup') return;

                mutate(getDirectorySwrKey(uuid, '/'), undefined);
                setServerFromState((s) =>
                    s?.uuid === uuid && s.status === 'restoring_backup'
                        ? { ...s, status, isTransferring, isNodeUnderMaintenance }
                        : s,
                );
            },
        },
    );

    useWebsocketEvent(SocketEvent.BACKUP_RESTORE_COMPLETED, () => {
        if (restoring) void checkRestore();
        else mutate(getDirectorySwrKey(uuid, '/'), undefined);
    });

    // Listen for the installation completion event and then fire off a request to fetch the updated
    // server information. This allows the server to automatically become available to the user if they
    // just sit on the page.
    useWebsocketEvent(SocketEvent.INSTALL_COMPLETED, () => {
        getServer(uuid).catch((error) => console.error(error));
    });

    // When we see the install started event immediately update the state to indicate such so that the
    // screens automatically update.
    useWebsocketEvent(SocketEvent.INSTALL_STARTED, () => {
        setServerFromState((s) => ({ ...s, status: 'installing' }));
    });

    return null;
};

export default InstallListener;

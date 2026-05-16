// Modified by Crabodactyl.
import http from '@/api/http';

export default async (uuid: string): Promise<void> => {
    await http.post(`/api/client/servers/elytra/${uuid}/settings/docker-image/revert`, {
        confirm: true,
    });
};

// Modified by Crabodactyl.
import http from '@/api/http';

export default async (uuid: string, startup: string): Promise<string> => {
    const { data } = await http.put(`/api/client/servers/elytra/${uuid}/startup/command`, {
        startup,
    });

    return data.meta.startup_command;
};

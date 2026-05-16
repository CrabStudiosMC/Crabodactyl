// Modified by Crabodactyl.
import http from '@/api/http';
import { Allocation } from '@/api/server/getServer';
import { rawDataToServerAllocation } from '@/api/transformers';

export default async (uuid: string): Promise<Allocation> => {
    const { data } = await http.post(`/api/client/servers/elytra/${uuid}/network/allocations`);

    return rawDataToServerAllocation(data);
};

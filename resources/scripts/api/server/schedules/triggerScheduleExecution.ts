// Modified by Crabodactyl.
import http from '@/api/http';

export default async (server: string, schedule: number): Promise<void> =>
    await http.post(`/api/client/servers/elytra/${server}/schedules/${schedule}/execute`);

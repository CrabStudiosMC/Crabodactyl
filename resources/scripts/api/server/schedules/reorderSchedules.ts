import http from '@/api/http';

/**
 * Persists a new ordering for a server's schedules. The `order` array contains
 * the schedule IDs in the desired display order.
 */
export default async (uuid: string, order: number[]): Promise<void> => {
    await http.post(`/api/client/servers/elytra/${uuid}/schedules/reorder`, { order });
};

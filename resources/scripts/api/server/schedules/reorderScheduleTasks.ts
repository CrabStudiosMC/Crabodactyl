import http from '@/api/http';

/**
 * Persists a new execution order for the tasks within a schedule. The `order`
 * array contains the task IDs in the desired order.
 */
export default async (uuid: string, schedule: number, order: number[]): Promise<void> => {
    await http.post(`/api/client/servers/elytra/${uuid}/schedules/${schedule}/tasks/reorder`, { order });
};

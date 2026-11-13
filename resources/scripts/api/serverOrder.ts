import getServers from '@/api/getServers';
import http from '@/api/http';
import { Server } from '@/api/server/getServer';

export async function getServersForReordering(rootAdmin: boolean): Promise<Server[]> {
    const params = { view: 'summary' as const, perPage: 100, type: rootAdmin ? 'admin-all' : undefined };
    const first = await getServers({ ...params, page: 1 });
    const remaining = await Promise.all(
        Array.from({ length: first.pagination.totalPages - 1 }, (_, index) =>
            getServers({ ...params, page: index + 2 }),
        ),
    );

    return [first, ...remaining].flatMap(({ items }) => items);
}

export async function updateServerOrder(order: string[]): Promise<void> {
    await http.put('/api/client/servers/order', { order });
}

export function createServerOrderSaver(): (order: string[]) => Promise<void> {
    let pending = Promise.resolve();

    return (order) => {
        const snapshot = [...order];
        const request = pending.then(() => updateServerOrder(snapshot));
        pending = request.catch(() => undefined);

        return request;
    };
}

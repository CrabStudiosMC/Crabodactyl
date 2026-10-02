// Modified by Crabodactyl.
import { isAxiosError } from 'axios';

import http from '@/api/http';

export default async (
    uuid: string,
    file: string,
    content: string,
    mode: 'create' | 'update' | 'upsert' = 'upsert',
): Promise<void> => {
    const write = (operation: 'create' | 'update') =>
        http.post(`/api/client/servers/elytra/${uuid}/files/write`, content, {
            params: { file, mode: operation },
            headers: {
                'Content-Type': 'text/plain',
            },
        });

    if (mode !== 'upsert') {
        await write(mode);
        return;
    }

    // Shared callers may create or update, but each operation needs its own permission.
    try {
        await write('update');
    } catch (error) {
        if (!isAxiosError(error) || ![403, 404].includes(error.response?.status ?? 0)) throw error;
        await write('create');
    }
};

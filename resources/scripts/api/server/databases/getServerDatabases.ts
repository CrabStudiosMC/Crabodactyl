// Modified by Crabodactyl.
import http from '@/api/http';
import { getGlobalDaemonType } from '@/api/server/getServer';

export type DatabaseDriver = 'mysql' | 'pgsql';

export interface ServerDatabase {
    id: string;
    name: string;
    username: string;
    driver: DatabaseDriver;
    connectionString: string;
    allowConnectionsFrom: string;
    password?: string;
    createdAt: Date | null;
}

export const rawDataToServerDatabase = (data: any): ServerDatabase => ({
    id: data.id,
    name: data.name,
    username: data.username,
    driver: (data.driver === 'pgsql' ? 'pgsql' : 'mysql') as DatabaseDriver,
    connectionString: `${data.host.address}:${data.host.port}`,
    allowConnectionsFrom: data.connections_from,
    password: data.relationships.password?.attributes?.password,
    createdAt: data.created_at ? new Date(data.created_at) : null,
});

export default (uuid: string, includePassword = true): Promise<ServerDatabase[]> => {
    const daemonType = getGlobalDaemonType();

    return new Promise((resolve, reject) => {
        http.get(`/api/client/servers/${daemonType}/${uuid}/databases`, {
            params: includePassword ? { include: 'password' } : undefined,
        })
            .then((response) =>
                resolve((response.data.data || []).map((item: any) => rawDataToServerDatabase(item.attributes))),
            )
            .catch(reject);
    });
};

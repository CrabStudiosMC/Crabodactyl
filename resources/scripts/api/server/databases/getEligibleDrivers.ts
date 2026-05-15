import http from '@/api/http';
import { DatabaseDriver } from '@/api/server/databases/getServerDatabases';
import { getGlobalDaemonType } from '@/api/server/getServer';

export default (uuid: string): Promise<DatabaseDriver[]> => {
    return new Promise((resolve, reject) => {
        http.get(`/api/client/servers/${getGlobalDaemonType()}/${uuid}/databases/eligible-drivers`)
            .then((response) => {
                const drivers: unknown[] = response.data?.drivers ?? [];
                resolve(
                    drivers
                        .filter((d): d is string => typeof d === 'string')
                        .map((d): DatabaseDriver => (d === 'pgsql' ? 'pgsql' : 'mysql')),
                );
            })
            .catch(reject);
    });
};

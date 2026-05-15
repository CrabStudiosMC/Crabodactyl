// Modified by Crabodactyl.
import http from '@/api/http';
import { DatabaseDriver, ServerDatabase, rawDataToServerDatabase } from '@/api/server/databases/getServerDatabases';
import { getGlobalDaemonType } from '@/api/server/getServer';

interface CreateDatabasePayload {
    databaseName: string;
    connectionsFrom: string;
    driver?: DatabaseDriver;
}

export default (uuid: string, data: CreateDatabasePayload): Promise<ServerDatabase> => {
    return new Promise((resolve, reject) => {
        http.post(
            `/api/client/servers/${getGlobalDaemonType()}/${uuid}/databases`,
            {
                database: data.databaseName,
                remote: data.connectionsFrom,
                driver: data.driver,
            },
            {
                params: { include: 'password' },
            },
        )
            .then((response) => resolve(rawDataToServerDatabase(response.data.attributes)))
            .catch(reject);
    });
};

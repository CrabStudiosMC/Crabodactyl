// Modified by Crabodactyl.
import http from '@/api/http';

export default (uuid: string): Promise<void> => {
    return new Promise((resolve, reject) => {
        http.post(`/api/client/servers/elytra/${uuid}/settings/reinstall`)
            .then(() => resolve())
            .catch(reject);
    });
};

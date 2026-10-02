// Modified by Crabodactyl.
import http from '@/api/http';

export default (server: string, file: string): Promise<string> => {
    return new Promise((resolve, reject) => {
        http.get(`/api/client/servers/elytra/${server}/files/contents`, {
            params: { file },
            transformResponse: (res: ArrayBuffer) =>
                new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(res),
            responseType: 'arraybuffer',
        })
            .then(({ data }) => resolve(data))
            .catch(reject);
    });
};

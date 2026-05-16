import http from '@/api/http';
import { getGlobalDaemonType } from '@/api/server/getServer';

interface Params {
    url: string;
    directory: string;
    filename?: string;
    useHeader?: boolean;
    foreground?: boolean;
}

export default (uuid: string, { url, directory, filename, useHeader, foreground }: Params): Promise<void> => {
    return new Promise((resolve, reject) => {
        http.post(`/api/client/servers/${getGlobalDaemonType()}/${uuid}/files/pull`, {
            url,
            directory,
            filename,
            use_header: useHeader,
            foreground,
        })
            .then(() => resolve())
            .catch(reject);
    });
};

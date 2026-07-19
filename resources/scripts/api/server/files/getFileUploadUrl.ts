// Modified by Crabodactyl.
import http from '@/api/http';

interface FileUploadConfiguration {
    url: string;
    maxFileSize: number;
}

export default (uuid: string): Promise<FileUploadConfiguration> => {
    return new Promise((resolve, reject) => {
        http.get(`/api/client/servers/elytra/${uuid}/files/upload`)
            .then(({ data }) =>
                resolve({
                    url: data.attributes.url,
                    maxFileSize: data.attributes.max_file_size,
                }),
            )
            .catch(reject);
    });
};

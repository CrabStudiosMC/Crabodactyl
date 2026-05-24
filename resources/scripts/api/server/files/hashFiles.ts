import http from '@/api/http';

export interface HashFilesResponse {
    /** Map of server-root-relative path (e.g. `/plugins/Foo.jar`) -> sha1 hex. */
    hashes: Record<string, string>;
    /** Paths that could not be hashed (missing, unreadable, etc.). */
    failed: string[];
}

/**
 * Asks the panel to compute SHA-1 digests for the given server-root-relative
 * file paths in a single round trip.
 */
export default async (uuid: string, files: string[]): Promise<HashFilesResponse> => {
    const { data } = await http.post(`/api/client/servers/elytra/${uuid}/files/hash`, {
        files,
        algorithm: 'sha1',
    });

    return {
        hashes: data?.hashes ?? {},
        failed: Array.isArray(data?.failed) ? data.failed : [],
    };
};

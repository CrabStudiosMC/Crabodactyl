import http from '@/api/http';

export type FileSearchMode = 'name' | 'content';

export interface FileSearchResult {
    path: string;
    name: string;
    is_file: boolean;
    line?: number;
    preview?: string;
}

export interface FileSearchResponse {
    results: FileSearchResult[];
    truncated: boolean;
    reason: 'results' | 'entries' | 'bytes' | 'time' | null;
    scanned_entries: number;
    scanned_files: number;
    skipped_files: number;
    skipped_directories: number;
    bytes_read: number;
}

export interface FileSearchOptions {
    directory: string;
    query: string;
    mode: FileSearchMode;
    caseSensitive: boolean;
}

export default async (uuid: string, options: FileSearchOptions, signal: AbortSignal): Promise<FileSearchResponse> => {
    const { data } = await http.get<FileSearchResponse>(`/api/client/servers/elytra/${uuid}/files/search`, {
        params: {
            directory: options.directory,
            query: options.query,
            mode: options.mode,
            case_sensitive: options.caseSensitive ? 1 : 0,
        },
        signal,
    });

    return data;
};

import http from '@/api/http';

interface BackupEntry {
    name: string;
    type: 'file' | 'dir';
    size: number;
}

const endpoint = (uuid: string, backup: string) =>
    `/api/client/servers/elytra/${uuid}/backups/${backup}/download/files`;

export const downloadBackupFiles = async (uuid: string, backup: string, paths: string[]) => {
    const { data } = await http.post(endpoint(uuid, backup), { paths });
    const url = new URL(data.attributes.url);

    // A native POST keeps long signed selections out of the request URL and
    // lets the browser save the archive without buffering it in JavaScript.
    const form = document.createElement('form');
    form.method = 'post';
    form.action = url.origin + url.pathname;
    const token = document.createElement('input');
    token.type = 'hidden';
    token.name = 'token';
    token.value = url.searchParams.get('token')!;
    form.append(token);
    document.body.append(form);
    form.submit();
    form.remove();
};

export const listBackupFiles = async (uuid: string, backup: string, path: string): Promise<BackupEntry[]> => {
    const { data } = await http.get(endpoint(uuid, backup), { params: { path } });
    const response = await fetch(data.attributes.url, { credentials: 'omit' });
    if (!response.ok) {
        throw new Error(
            response.status === 503 ? 'The backup is busy. Try again shortly.' : 'Could not read this backup folder.',
        );
    }
    const entries: BackupEntry[] = await response.json();
    return entries.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
};

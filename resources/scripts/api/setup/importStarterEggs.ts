import http, { httpErrorToHuman } from '@/api/http';

export default async function importStarterEggs(
    eggs: { id: string; name: string; category: string }[],
    onProgress?: (done: number) => void,
): Promise<string[]> {
    const failed: string[] = [];

    // Keep each import independent so a bad definition cannot undo the installation.
    for (const [index, egg] of eggs.entries()) {
        try {
            const { data } = await http.post('/admin/nests/import/preview', {
                source: 'catalogue',
                catalogue_id: egg.id,
            });
            if (!data.installed) {
                await http.post('/admin/nests/import', { token: data.token, nest_name: egg.category });
            }
        } catch (error) {
            failed.push(egg.name + ' — ' + httpErrorToHuman(error));
        }
        onProgress?.(index + 1);
    }

    return failed;
}

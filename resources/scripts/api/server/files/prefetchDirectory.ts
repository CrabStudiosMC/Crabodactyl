import { cleanDirectoryPath } from '@/helpers';
import { preload } from 'swr';

import loadDirectory from '@/api/server/files/loadDirectory';

import { getDirectorySwrKey } from '@/plugins/useFileManagerSwr';

/**
 * Warm SWR's cache for a directory we expect the user to navigate into next.
 * Called on debounced hover of a folder row, so a subsequent click resolves
 * instantly from cache instead of waiting on a fresh fetch.
 */
export default function prefetchDirectory(uuid: string, directory: string): void {
    preload(getDirectorySwrKey(uuid, directory), () => loadDirectory(uuid, cleanDirectoryPath(directory)));
}

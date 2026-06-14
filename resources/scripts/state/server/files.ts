// Modified by Crabodactyl.
import { cleanDirectoryPath } from '@/helpers';
import type { Action } from 'easy-peasy';
import { action } from 'easy-peasy';

import type { UploadOperation } from '@/lib/uploads';

type UploadOperationPatch = Partial<Omit<UploadOperation, 'id' | 'abort'>>;

interface ServerFileStore {
    directory: string;
    selectedFiles: string[];
    uploadOperations: Record<string, UploadOperation>;

    setDirectory: Action<ServerFileStore, string>;
    setSelectedFiles: Action<ServerFileStore, string[]>;
    appendSelectedFile: Action<ServerFileStore, string>;
    removeSelectedFile: Action<ServerFileStore, string>;

    pushUploadOperation: Action<ServerFileStore, UploadOperation>;
    patchUploadOperation: Action<ServerFileStore, { id: string; patch: UploadOperationPatch }>;
    removeUploadOperation: Action<ServerFileStore, string>;
    cancelUploadOperation: Action<ServerFileStore, string>;
    clearUploadOperations: Action<ServerFileStore>;
}

const files: ServerFileStore = {
    directory: '/',
    selectedFiles: [],
    uploadOperations: {},

    setDirectory: action((state, payload) => {
        state.directory = cleanDirectoryPath(payload);
    }),

    setSelectedFiles: action((state, payload) => {
        state.selectedFiles = payload;
    }),

    appendSelectedFile: action((state, payload) => {
        state.selectedFiles = state.selectedFiles.filter((f) => f !== payload).concat(payload);
    }),

    removeSelectedFile: action((state, payload) => {
        state.selectedFiles = state.selectedFiles.filter((f) => f !== payload);
    }),

    pushUploadOperation: action((state, payload) => {
        state.uploadOperations[payload.id] = payload;
    }),

    patchUploadOperation: action((state, { id, patch }) => {
        const operation = state.uploadOperations[id];
        if (operation === undefined) {
            return;
        }

        Object.assign(operation, patch);
    }),

    removeUploadOperation: action((state, payload) => {
        if (state.uploadOperations[payload] === undefined) {
            return;
        }

        delete state.uploadOperations[payload];
    }),

    cancelUploadOperation: action((state, payload) => {
        const operation = state.uploadOperations[payload];
        if (operation === undefined) {
            return;
        }

        // Aborting stops in-flight batches and prevents new ones from being
        // scheduled; the executor finalizes and removes the row shortly after.
        operation.abort.abort();
        operation.status = 'cancelled';
    }),

    clearUploadOperations: action((state) => {
        Object.values(state.uploadOperations).forEach((operation) => operation.abort.abort());

        state.uploadOperations = {};
    }),
};

export type { ServerFileStore, UploadOperationPatch };
export default files;

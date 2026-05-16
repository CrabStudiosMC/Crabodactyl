// Modified by Crabodactyl.
import { Action, action } from 'easy-peasy';
import { toast } from 'sonner';

import { FlashMessageType } from '@/components/MessageBox';

import { httpErrorToHuman } from '@/api/http';

// Routes a flash message (success/info/warning/error) to a sonner toast so
// the legacy in-page <FlashMessageRender> blocks don't need to render. All
// addFlash/addError/clearAndAddHttpError call sites still work — they just
// surface as corner toasts now instead of an orange box at the top of the
// page. Title (if present) is shown as the toast description.
const fireFlashToast = (flash: { type: FlashMessageType; title?: string; message: string }) => {
    const description = flash.title && flash.title !== flash.message ? flash.message : undefined;
    const body = description ? flash.title! : flash.message;
    // Use the body text as the toast id so two sources reporting the same
    // error (e.g. a SWR fetch + a click handler) collapse into one toast
    // instead of stacking duplicates.
    // Same id prefix used by other toast.error sites for SWR/HTTP errors
    // so a flash and a direct toast surfacing the same message collapse.
    const opts = { id: `${flash.type}:${body}`, description };
    switch (flash.type) {
        case 'success':
            toast.success(body, opts);
            break;
        case 'warning':
            toast.warning(body, opts);
            break;
        case 'info':
            toast.info(body, opts);
            break;
        case 'error':
        default:
            toast.error(body, opts);
            break;
    }
};

export interface FlashStore {
    items: FlashMessage[];
    addFlash: Action<FlashStore, FlashMessage>;
    addError: Action<FlashStore, { message: string; key?: string }>;
    clearAndAddHttpError: Action<FlashStore, { error?: Error | any | null; key?: string }>;
    clearFlashes: Action<FlashStore, string | void>;
}

export interface FlashMessage {
    id?: string;
    key?: string;
    type: FlashMessageType;
    title?: string;
    message: string;
}

const flashes: FlashStore = {
    items: [],

    addFlash: action((state, payload) => {
        state.items.push(payload);
        fireFlashToast(payload);
    }),

    addError: action((state, payload) => {
        const flash = { type: 'error' as const, title: 'Error', ...payload };
        state.items.push(flash);
        fireFlashToast(flash);
    }),

    clearAndAddHttpError: action((state, payload) => {
        if (!payload.error) {
            state.items = [];
            return;
        }
        console.error(payload.error);
        const flash = {
            type: 'error' as const,
            title: 'Error',
            key: payload.key,
            message: httpErrorToHuman(payload.error),
        };
        state.items = [flash];
        fireFlashToast(flash);
    }),

    clearFlashes: action((state, payload) => {
        state.items = payload ? state.items.filter((flashes) => flashes.key !== payload) : [];
    }),
};

export default flashes;

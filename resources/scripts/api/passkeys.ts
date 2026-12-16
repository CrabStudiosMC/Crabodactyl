import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';

import type { LoginResponse } from '@/api/auth/login';
import http, { httpErrorToHuman } from '@/api/http';

export interface Passkey {
    id: number;
    name: string;
    last_used_at: string | null;
}

export const passkeyUnavailable = !window.isSecureContext
    ? 'Passkeys require a secure connection. Open the panel over HTTPS.'
    : !browserSupportsWebAuthn()
      ? 'This browser does not support passkeys. Try a different browser or use your password.'
      : null;

export function passkeyError(error: unknown): string {
    if (error instanceof Error) {
        switch (error.name) {
            case 'AbortError':
            case 'NotAllowedError':
                return 'The passkey prompt was cancelled or timed out. Please try again.';
            case 'InvalidStateError':
                return 'This passkey is already registered. Try another device or password manager.';
            case 'NotSupportedError':
            case 'ConstraintError':
                return 'This device cannot use passkeys here. Try another device or password manager.';
            case 'SecurityError':
                return 'Passkeys are unavailable at this address. Check the panel URL.';
        }
        return httpErrorToHuman(error);
    }
    return 'Unable to use this passkey. Please try again.';
}

export async function loginWithPasskey(captcha: Record<string, string>): Promise<LoginResponse> {
    await http.get('/sanctum/csrf-cookie');
    const { data: optionsJSON } = await http.post('/auth/login/passkey/options');
    const credential = await startAuthentication({ optionsJSON });
    const { data } = await http.post('/auth/login/passkey', { ...captcha, credential });

    return {
        complete: data.data.complete,
        intended: data.data.intended,
        confirmationToken: data.data.confirmation_token,
    };
}

const url = '/account/passkeys';

export const listPasskeys = () => http.get<Passkey[]>(url).then(({ data }) => data);

export async function registerPasskey(name: string, password: string, onProgress: (message: string) => void) {
    onProgress('Checking your password…');
    const { data: optionsJSON } = await http.post(`${url}/options`, { password });
    onProgress('Waiting for your device or password manager…');
    const credential = await startRegistration({ optionsJSON });
    onProgress('Registering the passkey with the panel…');
    const { data } = await http.post<Passkey>(url, { name, credential });
    if (!data?.id) throw new Error('The panel did not confirm registration. Refresh your passkeys before retrying.');
    return data;
}

export const renamePasskey = (id: number, name: string) => http.patch(`${url}/${id}`, { name });
export const removePasskey = (id: number, password: string) => http.delete(`${url}/${id}`, { data: { password } });

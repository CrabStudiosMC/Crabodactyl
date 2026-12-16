import useSWR from 'swr';

import http from '@/api/http';

import { useUserSWRKey } from '@/plugins/useSWRKey';

export interface SignedInDevice {
    id: string;
    current: boolean;
    user_agent: string;
    ip_address: string | null;
    last_activity: string;
}

const url = '/account/devices/sessions';

export const useDevices = () =>
    useSWR(useUserSWRKey(['account', 'devices']), async () => (await http.get<SignedInDevice[]>(url)).data, {
        revalidateOnFocus: true,
        revalidateOnMount: true,
    });

export const signOutDevices = (target: string) => http.delete(target === 'all' ? url : `${url}/${target}`);

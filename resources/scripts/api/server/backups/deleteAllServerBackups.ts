// Modified by Crabodactyl.
import http from '@/api/http';

export default async (uuid: string, password: string, twoFactor: any, totpCode: any): Promise<number> => {
    const response = await http.delete(`/api/client/servers/elytra/${uuid}/backups/delete-all`, {
        data: {
            password: password,
            ...(twoFactor ? { totp_code: totpCode } : {}),
        },
    });

    return response.status;
};

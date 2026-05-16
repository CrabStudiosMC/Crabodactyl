// Modified by Crabodactyl.
import http from '@/api/http';

interface ApplyEggChangeData {
    egg_id: number;
    nest_id: number;
    docker_image?: string;
    startup_command?: string;
    environment?: Record<string, string>;
    should_backup?: boolean;
    should_wipe?: boolean;
}

export default async (uuid: string, data: ApplyEggChangeData): Promise<void> => {
    return http.post(`/api/client/servers/elytra/${uuid}/settings/egg/apply`, data);
};

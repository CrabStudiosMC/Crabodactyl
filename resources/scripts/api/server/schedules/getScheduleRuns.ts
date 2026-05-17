import http, { PaginatedResult, getPaginationSet } from '@/api/http';

export interface ScheduleRun {
    id: number;
    status: 'running' | 'success' | 'failed';
    trigger: 'manual' | 'cron';
    errorMessage: string | null;
    startedAt: Date | null;
    finishedAt: Date | null;
}

export type ScheduleRunsPage = PaginatedResult<ScheduleRun>;

const rawToRun = (row: any): ScheduleRun => ({
    id: row.id,
    status: row.status,
    trigger: row.trigger,
    errorMessage: row.error_message ?? null,
    startedAt: row.started_at ? new Date(row.started_at) : null,
    finishedAt: row.finished_at ? new Date(row.finished_at) : null,
});

export default async (uuid: string, scheduleId: number, page = 1, perPage = 12): Promise<ScheduleRunsPage> => {
    const { data } = await http.get(`/api/client/servers/elytra/${uuid}/schedules/${scheduleId}/runs`, {
        params: { page, per_page: perPage },
    });

    return {
        items: (data.data || []).map((row: any) => rawToRun(row.attributes)),
        pagination: getPaginationSet(data.meta?.pagination ?? {}),
    };
};

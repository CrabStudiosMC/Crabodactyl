// Modified by Crabodactyl.
import http from '@/api/http';

export interface ActiveRun {
    id: number;
    startedAt: Date | null;
}

export interface LastRun {
    id: number;
    status: 'success' | 'failed';
    trigger: 'manual' | 'cron';
    startedAt: Date | null;
    finishedAt: Date | null;
    errorMessage: string | null;
}

export interface Schedule {
    id: number;
    name: string;
    sortOrder: number;
    cron: {
        dayOfWeek: string;
        month: string;
        dayOfMonth: string;
        hour: string;
        minute: string;
    };
    isActive: boolean;
    onlyWhenOnline: boolean;
    lastRunAt: Date | null;
    nextRunAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    activeRun: ActiveRun | null;
    lastRun: LastRun | null;

    tasks: Task[];
}

export interface Task {
    id: number;
    sequenceId: number;
    action: string;
    payload: string;
    timeOffset: number;
    isQueued: boolean;
    continueOnFailure: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export const rawDataToServerTask = (data: any): Task => ({
    id: data.id,
    sequenceId: data.sequence_id,
    action: data.action,
    payload: data.payload,
    timeOffset: data.time_offset,
    isQueued: data.is_queued,
    continueOnFailure: data.continue_on_failure,
    createdAt: new Date(data.created_at),
    updatedAt: new Date(data.updated_at),
});

export const rawDataToServerSchedule = (data: any): Schedule => ({
    id: data.id,
    name: data.name,
    sortOrder: data.sort_order ?? 0,
    cron: {
        dayOfWeek: data.cron.day_of_week,
        month: data.cron.month,
        dayOfMonth: data.cron.day_of_month,
        hour: data.cron.hour,
        minute: data.cron.minute,
    },
    isActive: data.is_active,
    onlyWhenOnline: data.only_when_online,
    lastRunAt: data.last_run_at ? new Date(data.last_run_at) : null,
    nextRunAt: data.next_run_at ? new Date(data.next_run_at) : null,
    createdAt: new Date(data.created_at),
    updatedAt: new Date(data.updated_at),
    activeRun: data.active_run
        ? {
              id: data.active_run.id,
              startedAt: data.active_run.started_at ? new Date(data.active_run.started_at) : null,
          }
        : null,
    lastRun: data.last_run
        ? {
              id: data.last_run.id,
              status: data.last_run.status,
              trigger: data.last_run.trigger,
              startedAt: data.last_run.started_at ? new Date(data.last_run.started_at) : null,
              finishedAt: data.last_run.finished_at ? new Date(data.last_run.finished_at) : null,
              errorMessage: data.last_run.error_message ?? null,
          }
        : null,
    tasks: (data.relationships?.tasks?.data || []).map((row: any) => rawDataToServerTask(row.attributes)),
});

export default async (uuid: string): Promise<Schedule[]> => {
    const { data } = await http.get(`/api/client/servers/elytra/${uuid}/schedules`, {
        params: {
            include: ['tasks'],
        },
    });

    return (data.data || []).map((row: any) => rawDataToServerSchedule(row.attributes));
};

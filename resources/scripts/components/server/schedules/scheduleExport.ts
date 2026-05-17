import { Schedule, Task } from '@/api/server/schedules/getServerSchedules';

export interface ExportedTask {
    action: string;
    payload: string;
    timeOffset: number;
    continueOnFailure: boolean;
    sequenceId: number;
}

export interface ExportedSchedule {
    version: 1;
    schedule: {
        name: string;
        isActive: boolean;
        onlyWhenOnline: boolean;
        cron: {
            minute: string;
            hour: string;
            dayOfMonth: string;
            month: string;
            dayOfWeek: string;
        };
    };
    tasks: ExportedTask[];
}

const TASK_ACTIONS = new Set(['command', 'power', 'backup']);

export const serializeSchedule = (schedule: Schedule): ExportedSchedule => ({
    version: 1,
    schedule: {
        name: schedule.name,
        isActive: schedule.isActive,
        onlyWhenOnline: schedule.onlyWhenOnline,
        cron: { ...schedule.cron },
    },
    tasks: [...schedule.tasks]
        .sort((a, b) => a.sequenceId - b.sequenceId)
        .map((t: Task) => ({
            action: t.action,
            payload: t.payload ?? '',
            timeOffset: t.timeOffset ?? 0,
            continueOnFailure: !!t.continueOnFailure,
            sequenceId: t.sequenceId,
        })),
});

export const downloadScheduleJson = (schedule: Schedule): void => {
    const data = serializeSchedule(schedule);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const safeName = schedule.name.replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'schedule';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.schedule.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

/**
 * Parses raw JSON and returns a validated ExportedSchedule, or throws with a
 * user-readable error message.
 */
export const parseImportedSchedule = (raw: string): ExportedSchedule => {
    let parsed: any;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('File is not valid JSON.');
    }

    if (!parsed || typeof parsed !== 'object') throw new Error('Top-level value must be an object.');
    if (parsed.version !== 1) throw new Error(`Unsupported schedule export version: ${parsed.version}.`);

    const s = parsed.schedule;
    if (!s || typeof s !== 'object') throw new Error('Missing or invalid "schedule" object.');
    if (typeof s.name !== 'string' || !s.name.trim()) throw new Error('Schedule name is required.');
    if (typeof s.isActive !== 'boolean') throw new Error('schedule.isActive must be a boolean.');
    if (typeof s.onlyWhenOnline !== 'boolean') throw new Error('schedule.onlyWhenOnline must be a boolean.');
    const cron = s.cron;
    if (!cron || typeof cron !== 'object') throw new Error('Missing "schedule.cron" object.');
    for (const key of ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'] as const) {
        if (typeof cron[key] !== 'string' || !cron[key].length) {
            throw new Error(`schedule.cron.${key} is required.`);
        }
    }

    const tasksRaw = parsed.tasks;
    if (!Array.isArray(tasksRaw)) throw new Error('"tasks" must be an array.');

    const tasks: ExportedTask[] = tasksRaw.map((t, i) => {
        if (!t || typeof t !== 'object') throw new Error(`tasks[${i}] is not an object.`);
        if (!TASK_ACTIONS.has(t.action)) {
            throw new Error(`tasks[${i}].action must be one of: ${[...TASK_ACTIONS].join(', ')}.`);
        }
        return {
            action: t.action,
            payload: typeof t.payload === 'string' ? t.payload : '',
            timeOffset: Number.isFinite(t.timeOffset) ? Math.max(0, Math.trunc(t.timeOffset)) : 0,
            continueOnFailure: !!t.continueOnFailure,
            sequenceId: Number.isFinite(t.sequenceId) ? Math.max(1, Math.trunc(t.sequenceId)) : i + 1,
        };
    });

    return {
        version: 1,
        schedule: {
            name: s.name.trim(),
            isActive: s.isActive,
            onlyWhenOnline: s.onlyWhenOnline,
            cron: {
                minute: cron.minute,
                hour: cron.hour,
                dayOfMonth: cron.dayOfMonth,
                month: cron.month,
                dayOfWeek: cron.dayOfWeek,
            },
        },
        tasks: tasks.sort((a, b) => a.sequenceId - b.sequenceId),
    };
};

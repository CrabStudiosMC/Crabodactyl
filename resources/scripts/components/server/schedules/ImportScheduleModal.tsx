import { useState } from 'react';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import Modal, { RequiredModalProps } from '@/components/elements/Modal';
import Spinner from '@/components/elements/Spinner';

import { httpErrorToHuman } from '@/api/http';
import createOrUpdateSchedule from '@/api/server/schedules/createOrUpdateSchedule';
import createOrUpdateScheduleTask from '@/api/server/schedules/createOrUpdateScheduleTask';
import getServerSchedules from '@/api/server/schedules/getServerSchedules';

import { ServerContext } from '@/state/server';

import { ExportedSchedule, parseImportedSchedule } from './scheduleExport';

interface Props extends RequiredModalProps {
    uuid: string;
}

const ImportScheduleModal = ({ visible, onDismissed, uuid }: Props) => {
    const [text, setText] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const setSchedules = ServerContext.useStoreActions((actions) => actions.schedules.setSchedules);

    const reset = () => {
        setText('');
        setError(null);
        setIsSubmitting(false);
    };

    const handleFile = (file: File) => {
        const reader = new FileReader();
        reader.onload = () => setText(String(reader.result ?? ''));
        reader.onerror = () => setError('Could not read file.');
        reader.readAsText(file);
    };

    const doImport = async () => {
        setError(null);
        let exported: ExportedSchedule;
        try {
            exported = parseImportedSchedule(text);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Invalid schedule file.');
            return;
        }

        setIsSubmitting(true);
        try {
            const created = await createOrUpdateSchedule(uuid, {
                name: exported.schedule.name,
                isActive: exported.schedule.isActive,
                onlyWhenOnline: exported.schedule.onlyWhenOnline,
                cron: exported.schedule.cron,
            });

            // Tasks are sequence-sensitive — submit in order so the backend
            // assigns the same sequence IDs as the source.
            for (const task of exported.tasks) {
                await createOrUpdateScheduleTask(uuid, created.id, undefined, {
                    action: task.action,
                    payload: task.payload,
                    timeOffset: task.timeOffset,
                    continueOnFailure: task.continueOnFailure,
                });
            }

            const fresh = await getServerSchedules(uuid);
            setSchedules(fresh);

            toast.success(
                `Imported "${exported.schedule.name}" with ${exported.tasks.length} task${exported.tasks.length === 1 ? '' : 's'}.`,
            );
            reset();
            onDismissed();
        } catch (e) {
            setIsSubmitting(false);
            setError(httpErrorToHuman(e) || 'Import failed.');
        }
    };

    return (
        <Modal
            visible={visible}
            onDismissed={() => {
                reset();
                onDismissed();
            }}
            title='Import schedule'
            showSpinnerOverlay={isSubmitting}
        >
            <div className='space-y-4 w-full'>
                <p className='text-sm text-zinc-400'>
                    Import a schedule and its tasks from a JSON file previously exported from this panel. The new
                    schedule is created fresh — existing schedules are not modified.
                </p>

                <div>
                    <label className='block text-xs uppercase tracking-wide text-zinc-400 mb-2'>JSON file</label>
                    <input
                        type='file'
                        accept='application/json,.json'
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleFile(file);
                        }}
                        className='block w-full text-sm text-zinc-300 file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border file:border-[#ffffff14] file:bg-[#ffffff08] file:text-zinc-200 file:cursor-pointer hover:file:bg-[#ffffff10]'
                    />
                </div>

                <div>
                    <label className='block text-xs uppercase tracking-wide text-zinc-400 mb-2'>Or paste JSON</label>
                    <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        rows={10}
                        spellCheck={false}
                        placeholder='{ "version": 1, "schedule": { ... }, "tasks": [ ... ] }'
                        className='w-full px-3 py-2 rounded-lg bg-[#ffffff0a] border border-[#ffffff14] text-zinc-100 placeholder-zinc-500 font-mono text-xs focus:border-brand focus:outline-none resize-y'
                    />
                </div>

                {error && (
                    <div className='px-3 py-2 rounded-md border border-red-500/30 bg-red-500/10 text-red-200 text-sm'>
                        {error}
                    </div>
                )}

                <div className='flex justify-end gap-2 pb-2'>
                    <ActionButton
                        variant='secondary'
                        onClick={() => {
                            reset();
                            onDismissed();
                        }}
                        disabled={isSubmitting}
                    >
                        Cancel
                    </ActionButton>
                    <ActionButton variant='primary' onClick={doImport} disabled={isSubmitting || !text.trim()}>
                        {isSubmitting && <Spinner size='small' isWhite />}
                        {isSubmitting ? 'Importing…' : 'Import'}
                    </ActionButton>
                </div>
            </div>
        </Modal>
    );
};

export default ImportScheduleModal;

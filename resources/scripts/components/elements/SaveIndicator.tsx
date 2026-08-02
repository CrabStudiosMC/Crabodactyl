import Spinner from '@/components/elements/Spinner';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export const SAVED_INDICATOR_DURATION = 1500;

const SaveIndicator = ({ state }: { state: SaveState }) => {
    if (state === 'idle') return null;

    if (state === 'saved') {
        return <span className='text-xs text-green-300'>Saved</span>;
    }

    if (state === 'error') {
        return <span className='text-xs text-red-300'>Save failed</span>;
    }

    return (
        <span className='inline-flex items-center gap-2 text-xs text-zinc-400'>
            <Spinner size='small' />
            Saving…
        </span>
    );
};

export default SaveIndicator;

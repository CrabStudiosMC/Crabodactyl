// Modified by Crabodactyl.
import { Checkbox } from '@/components/elements/CheckboxNew';

import { ServerContext } from '@/state/server';

import { fileSelectionState } from './fileSelectionState';

const SelectFileCheckbox = ({ name }: { name: string }) => {
    const isChecked = ServerContext.useStoreState((state) => state.files.selectedFiles.indexOf(name) >= 0);
    const appendSelectedFile = ServerContext.useStoreActions((actions) => actions.files.appendSelectedFile);
    const removeSelectedFile = ServerContext.useStoreActions((actions) => actions.files.removeSelectedFile);
    const setSelectedFiles = ServerContext.useStoreActions((actions) => actions.files.setSelectedFiles);

    // Intercept clicks in the capture phase so we can implement shift-click
    // range selection without Radix' default toggle kicking in.
    const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.shiftKey && fileSelectionState.anchor && fileSelectionState.anchor !== name) {
            const order = fileSelectionState.orderedNames;
            const a = order.indexOf(fileSelectionState.anchor);
            const b = order.indexOf(name);
            if (a >= 0 && b >= 0) {
                e.preventDefault();
                e.stopPropagation();
                const [start, end] = a < b ? [a, b] : [b, a];
                setSelectedFiles(order.slice(start, end + 1));
                return;
            }
        }
        // Plain click — record the anchor so a future shift-click can use it.
        fileSelectionState.anchor = name;
    };

    return (
        <div onClickCapture={handleClickCapture} className='inline-flex'>
            <Checkbox
                className='ml-4'
                name={'selectedFiles'}
                value={name}
                checked={isChecked}
                onCheckedChange={isChecked ? () => removeSelectedFile(name) : () => appendSelectedFile(name)}
            />
        </div>
    );
};

export default SelectFileCheckbox;

// Modified by Crabodactyl.
import { ChevronDown, ChevronUp, Code, Lock } from '@gravity-ui/icons';
import debounce from 'debounce';
import { memo, useState } from 'react';
import isEqual from 'react-fast-compare';

import FlashMessageRender from '@/components/FlashMessageRender';
import CopyOnClick from '@/components/elements/CopyOnClick';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import { SaveState } from '@/components/elements/SaveIndicator';
import { Switch } from '@/components/elements/SwitchV2';

import { ServerEggVariable } from '@/api/server/types';
import updateStartupVariable from '@/api/server/updateStartupVariable';
import getServerStartup from '@/api/swr/getServerStartup';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';
import { usePermissions } from '@/plugins/usePermissions';

interface Props {
    variable: ServerEggVariable;
    onSaveStateChange?: (source: string, state: SaveState) => void;
}

const VariableBox = ({ variable, onSaveStateChange }: Props) => {
    const FLASH_KEY = `server:startup:${variable.envVariable}`;
    const saveSource = `variable:${variable.envVariable}`;

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const [canEdit] = usePermissions(['startup.update']);
    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const { mutate } = getServerStartup(uuid);
    const [dropDownOpen, setDropDownOpen] = useState(false);

    const setVariableValue = debounce((value: string) => {
        onSaveStateChange?.(saveSource, 'saving');
        clearFlashes(FLASH_KEY);

        updateStartupVariable(uuid, variable.envVariable, value)
            .then(([response, invocation]) =>
                mutate(
                    (data) => ({
                        ...data!,
                        invocation,
                        variables: (data!.variables || []).map((v) =>
                            v.envVariable === response.envVariable ? response : v,
                        ),
                    }),
                    false,
                ),
            )
            .then(() => onSaveStateChange?.(saveSource, 'saved'))
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ key: FLASH_KEY, error });
                onSaveStateChange?.(saveSource, 'error');
            });
    }, 500);

    const queueVariableValue = (value: string) => {
        onSaveStateChange?.(saveSource, 'dirty');
        setVariableValue(value);
    };

    const useSwitch = variable.rules.some(
        (v) => v === 'boolean' || v === 'in:0,1' || v === 'in:1,0' || v === 'in:true,false' || v === 'in:false,true',
    );
    const isStringSwitch = variable.rules.some((v) => v === 'string');
    const selectValues = variable.rules.find((v) => v.startsWith('in:'))?.split(',') || [];

    const editable = canEdit && variable.isEditable;

    return (
        <div className='flex flex-col gap-3 bg-[#181818] border-[1px] border-[#ffffff14] p-4 rounded-xl hover:border-[#ffffff25] transition-colors'>
            <FlashMessageRender byKey={FLASH_KEY} />
            <div className='flex items-start justify-between gap-3'>
                <div className='flex items-center gap-2 min-w-0'>
                    {!variable.isEditable && (
                        <Lock
                            width={22}
                            height={22}
                            fill='currentColor'
                            className='text-zinc-500 w-3.5 h-3.5 shrink-0'
                        />
                    )}
                    <span className='text-sm font-semibold text-zinc-100 break-words'>{variable.name}</span>
                </div>
                <CopyOnClick text={`{{${variable.envVariable}}}`}>
                    <button
                        type='button'
                        className='shrink-0 text-brand opacity-70 hover:opacity-100 transition-opacity cursor-pointer'
                        title={`Copy {{${variable.envVariable}}}`}
                    >
                        <Code width={16} height={16} fill='currentColor' />
                    </button>
                </CopyOnClick>
            </div>

            {useSwitch ? (
                <div className='flex items-center justify-between px-3 py-2 bg-[#ffffff06] border border-[#ffffff10] rounded-lg'>
                    <span className='text-sm font-medium text-zinc-300'>
                        {isStringSwitch
                            ? variable.serverValue === 'true'
                                ? 'Enabled'
                                : 'Disabled'
                            : variable.serverValue === '1'
                              ? 'On'
                              : 'Off'}
                    </span>
                    <Switch
                        disabled={!editable}
                        name={variable.envVariable}
                        defaultChecked={isStringSwitch ? variable.serverValue === 'true' : variable.serverValue === '1'}
                        onCheckedChange={() => {
                            if (editable) {
                                if (isStringSwitch) {
                                    queueVariableValue(variable.serverValue === 'true' ? 'false' : 'true');
                                } else {
                                    queueVariableValue(variable.serverValue === '1' ? '0' : '1');
                                }
                            }
                        }}
                    />
                </div>
            ) : selectValues.length > 0 && (variable.serverValue ?? variable.defaultValue) ? (
                <div
                    data-focus-field
                    className='flex items-stretch border border-[#ffffff14] rounded-lg overflow-hidden'
                >
                    <span className='flex items-center px-3 font-mono text-xs text-zinc-500 bg-[#ffffff06] border-r border-[#ffffff10] whitespace-nowrap'>
                        {`{{${variable.envVariable}}}`}
                    </span>
                    <DropdownMenu onOpenChange={(open) => setDropDownOpen(open)}>
                        <DropdownMenuTrigger asChild>
                            <button
                                className='flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 text-sm bg-transparent hover:bg-[#ffffff06] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors'
                                disabled={!editable}
                            >
                                <span className='font-mono text-zinc-100 truncate text-left'>
                                    {variable.serverValue}
                                </span>
                                {dropDownOpen ? (
                                    <ChevronUp
                                        width={14}
                                        height={14}
                                        fill='currentColor'
                                        className='opacity-60 shrink-0'
                                    />
                                ) : (
                                    <ChevronDown
                                        width={14}
                                        height={14}
                                        fill='currentColor'
                                        className='opacity-60 shrink-0'
                                    />
                                )}
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            className='[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                            sideOffset={6}
                        >
                            <DropdownMenuRadioGroup
                                value={variable.serverValue ?? ''}
                                onValueChange={queueVariableValue}
                            >
                                {selectValues.map((selectValue) => (
                                    <DropdownMenuRadioItem
                                        key={selectValue.replace('in:', '')}
                                        value={selectValue.replace('in:', '')}
                                        className='cursor-pointer'
                                    >
                                        {selectValue.replace('in:', '')}
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            ) : (
                <div
                    data-focus-field
                    className='flex items-stretch border border-[#ffffff14] rounded-lg overflow-hidden transition-colors'
                >
                    <span className='flex items-center px-3 font-mono text-xs text-zinc-500 bg-[#ffffff06] border-r border-[#ffffff10] whitespace-nowrap'>
                        {`{{${variable.envVariable}}}`}
                    </span>
                    <input
                        className='flex-1 min-w-0 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none disabled:opacity-60 disabled:cursor-not-allowed'
                        onChange={(e) => {
                            if (editable) queueVariableValue(e.currentTarget.value);
                        }}
                        readOnly={!editable}
                        name={variable.envVariable}
                        defaultValue={variable.serverValue ?? ''}
                        placeholder={variable.defaultValue || 'Enter value…'}
                        disabled={!editable}
                    />
                </div>
            )}

            {variable.description && (
                <p className='text-xs text-zinc-400 leading-relaxed break-words'>{variable.description}</p>
            )}
        </div>
    );
};

export default memo(VariableBox, isEqual);

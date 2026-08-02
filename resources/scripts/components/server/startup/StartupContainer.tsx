// Modified by Crabodactyl.
import { Check, ChevronDown } from '@gravity-ui/icons';
import debounce from 'debounce';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import isEqual from 'react-fast-compare';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import CopyOnClick from '@/components/elements/CopyOnClick';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import Pagination from '@/components/elements/Pagination';
import { SAVED_INDICATOR_DURATION, SaveState } from '@/components/elements/SaveIndicator';
import { ServerError } from '@/components/elements/ScreenBlock';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import TitledGreyBox from '@/components/elements/TitledGreyBox';
import { Dialog } from '@/components/elements/dialog';
import { StartupSkeleton } from '@/components/server/settings/SettingsSkeletons';
import VariableBox from '@/components/server/startup/VariableBox';

import { httpErrorToHuman } from '@/api/http';
import processStartupCommand from '@/api/server/processStartupCommand';
import resetStartupCommand from '@/api/server/resetStartupCommand';
import revertDockerImage from '@/api/server/revertDockerImage';
import setSelectedDockerImage from '@/api/server/setSelectedDockerImage';
import updateStartupCommand from '@/api/server/updateStartupCommand';
import getServerStartup from '@/api/swr/getServerStartup';

import { ServerContext } from '@/state/server';

import { useDeepCompareEffect } from '@/plugins/useDeepCompareEffect';
import useFlash from '@/plugins/useFlash';
import { usePermissions } from '@/plugins/usePermissions';

/**
 * Chrome-free wrapper used when the container is embedded as a section of the
 * Settings page instead of rendered as its own route. Top-level so React keeps
 * a stable component identity across renders. The embedded variant still needs
 * its own FlashMessageRender since ServerContentBlock normally provides it.
 */
const StartupWrapper = ({ embedded, children }: { embedded: boolean; children: React.ReactNode }) =>
    embedded ? (
        <div>
            <FlashMessageRender byKey={'startup:image'} />
            {children}
        </div>
    ) : (
        <ServerContentBlock title={'Startup Settings'} showFlashKey={'startup:image'}>
            {children}
        </ServerContentBlock>
    );

interface Props {
    embedded?: boolean;
    onSaveStateChange?: (state: SaveState) => void;
}

const StartupContainer = ({ embedded = false, onSaveStateChange }: Props) => {
    const [loading, setLoading] = useState(false);
    const [commandLoading, setCommandLoading] = useState(false);
    const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({});
    const savedTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
    const [commandValue, setCommandValue] = useState('');
    const [liveProcessedCommand, setLiveProcessedCommand] = useState('');
    const [revertModalVisible, setRevertModalVisible] = useState(false);
    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const [canEditCommand] = usePermissions(['startup.command']);
    const [canEditDockerImage] = usePermissions(['startup.docker-image']);

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const server = ServerContext.useStoreState((state) => state.server.data!, isEqual);
    const variables = ServerContext.useStoreState(
        ({ server }) => ({
            variables: server.data!.variables,
            invocation: server.data!.invocation,
            dockerImage: server.data!.dockerImage,
        }),
        isEqual,
    );

    const { data, error, isValidating, mutate } = getServerStartup(uuid, {
        ...variables,
        dockerImages: { [variables.dockerImage]: variables.dockerImage },
        rawStartupCommand: '',
    });

    const ITEMS_PER_PAGE = 6;
    const [currentPage, setCurrentPage] = useState(1);

    const updateSaveState = useCallback((source: string, state: SaveState) => {
        if (savedTimersRef.current[source]) {
            clearTimeout(savedTimersRef.current[source]);
            delete savedTimersRef.current[source];
        }

        setSaveStates((current) => {
            if (state === 'idle') {
                if (!current[source]) return current;

                const next = { ...current };
                delete next[source];
                return next;
            }

            return current[source] === state ? current : { ...current, [source]: state };
        });

        if (state === 'saved') {
            savedTimersRef.current[source] = setTimeout(() => {
                setSaveStates((current) => {
                    if (current[source] !== 'saved') return current;

                    const next = { ...current };
                    delete next[source];
                    return next;
                });
                delete savedTimersRef.current[source];
            }, SAVED_INDICATOR_DURATION);
        }
    }, []);

    const currentSaveStates = Object.values(saveStates);
    const saveState: SaveState = currentSaveStates.includes('error')
        ? 'error'
        : currentSaveStates.includes('saving')
          ? 'saving'
          : currentSaveStates.includes('dirty')
            ? 'dirty'
            : currentSaveStates.includes('saved')
              ? 'saved'
              : 'idle';

    useEffect(() => {
        onSaveStateChange?.(saveState);
    }, [onSaveStateChange, saveState]);

    useEffect(
        () => () => {
            Object.values(savedTimersRef.current).forEach(clearTimeout);
            onSaveStateChange?.('idle');
        },
        [onSaveStateChange],
    );

    const paginatedVariables = data
        ? data.variables.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)
        : [];

    const setServerFromState = ServerContext.useStoreActions((actions) => actions.server.setServerFromState);
    const isCustomImage =
        data &&
        !Object.values(data.dockerImages)
            .map((v) => v.toLowerCase())
            .includes(variables.dockerImage.toLowerCase());

    useEffect(() => {
        mutate();
    }, [mutate]);

    useDeepCompareEffect(() => {
        if (!data) return;

        setServerFromState((s) => ({
            ...s,
            invocation: data.invocation,
            variables: data.variables,
        }));
    }, [data]);

    // Seed local state once the SWR data lands so the editable input renders the current command.
    useEffect(() => {
        if (data && commandValue === '') {
            setCommandValue(data.rawStartupCommand || '');
            setLiveProcessedCommand(data.invocation);
        }
    }, [data]);

    const updateSelectedDockerImage = (image: string) => {
        const startedAt = Date.now();
        setLoading(true);
        updateSaveState('docker-image', 'saving');
        clearFlashes('startup:image');

        setSelectedDockerImage(uuid, image)
            .then(() => {
                setServerFromState((s) => ({ ...s, dockerImage: image }));
                updateSaveState('docker-image', 'saved');
            })
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ key: 'startup:image', error });
                updateSaveState('docker-image', 'error');
            })
            .finally(() => {
                const remaining = Math.max(0, 500 - (Date.now() - startedAt));
                setTimeout(() => setLoading(false), remaining);
            });
    };

    const revertToEggDefault = () => {
        setLoading(true);
        updateSaveState('docker-image', 'saving');
        clearFlashes('startup:image');

        revertDockerImage(uuid)
            .then(() => {
                // Get the first docker image from the egg as the default
                const defaultImage = data ? Object.values(data.dockerImages)[0] || '' : '';
                setServerFromState((s) => ({ ...s, dockerImage: defaultImage }));
                setRevertModalVisible(false);
                updateSaveState('docker-image', 'saved');
            })
            .catch((error) => {
                console.error(error);
                clearAndAddHttpError({ key: 'startup:image', error });
                updateSaveState('docker-image', 'error');
            })
            .finally(() => setLoading(false));
    };

    const processCommandLive = async (rawCommand: string): Promise<string> => {
        try {
            return await processStartupCommand(uuid, rawCommand);
        } catch (error) {
            console.error('Failed to process command:', error);
            return rawCommand;
        }
    };

    // Persist + live-process the command. Debounced so we don't fire on every keystroke.
    const persistCommand = useMemo(
        () =>
            debounce((value: string) => {
                const startedAt = Date.now();
                setCommandLoading(true);
                updateSaveState('startup-command', 'saving');
                clearFlashes('startup:command');

                Promise.all([updateStartupCommand(uuid, value), processCommandLive(value)])
                    .then(([invocation, processed]) => {
                        mutate(
                            (d) => ({
                                ...d!,
                                invocation,
                                rawStartupCommand: value,
                            }),
                            false,
                        );
                        setLiveProcessedCommand(processed);
                        updateSaveState('startup-command', 'saved');
                    })
                    .catch((error) => {
                        console.error(error);
                        clearAndAddHttpError({ key: 'startup:command', error });
                        updateSaveState('startup-command', 'error');
                    })
                    .finally(() => {
                        const remaining = Math.max(0, 500 - (Date.now() - startedAt));
                        setTimeout(() => setCommandLoading(false), remaining);
                    });
            }, 600),
        [uuid, mutate, clearFlashes, clearAndAddHttpError, updateSaveState],
    );

    const handleCommandChange = (value: string) => {
        setCommandValue(value);
        updateSaveState('startup-command', 'dirty');
        persistCommand(value);
    };

    const restoreDefaultCommand = async () => {
        updateSaveState('startup-command', 'saving');

        try {
            const defaultCommand = await resetStartupCommand(uuid);
            setCommandValue(defaultCommand);
            persistCommand(defaultCommand);
        } catch (error) {
            console.error('Failed to load default command:', error);
            updateSaveState('startup-command', 'error');
        }
    };

    const serverVariables = data && data.variables.length > 0 && (
        <>
            <div className='grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2'>
                {paginatedVariables.map((variable) => (
                    <VariableBox key={variable.envVariable} variable={variable} onSaveStateChange={updateSaveState} />
                ))}
            </div>
            {data.variables.length > ITEMS_PER_PAGE && (
                <div className='mt-6 pt-4 border-t border-[#ffffff10]'>
                    <Pagination
                        data={{
                            items: paginatedVariables,
                            pagination: {
                                currentPage,
                                totalPages: Math.ceil(data.variables.length / ITEMS_PER_PAGE),
                                total: data.variables.length,
                                count: data.variables.length,
                                perPage: ITEMS_PER_PAGE,
                            },
                        }}
                        onPageSelect={setCurrentPage}
                    >
                        {() => <></>}
                    </Pagination>
                </div>
            )}
        </>
    );

    return !data ? (
        !error || (error && isValidating) ? (
            // Embedded on the Settings page: render the same fixed-height
            // skeleton the Suspense fallback uses so the ~1s data fetch doesn't
            // shift the rest of the page when it resolves.
            embedded ? (
                <StartupSkeleton />
            ) : (
                <div className='flex items-center justify-center min-h-[60vh]'>
                    <div className='flex flex-col items-center gap-4'>
                        <Spinner centered size={Spinner.Size.LARGE} />
                        <p className='text-sm text-neutral-400'>Loading startup configuration...</p>
                    </div>
                </div>
            )
        ) : embedded ? (
            <p className='py-6 text-sm text-red-400'>{httpErrorToHuman(error)}</p>
        ) : (
            <ServerError title={'Oops!'} message={httpErrorToHuman(error)} />
        )
    ) : (
        <StartupWrapper embedded={embedded}>
            <Dialog.Confirm
                open={revertModalVisible}
                title={'Revert Docker Image'}
                confirm={'Yes, revert to default'}
                onClose={() => setRevertModalVisible(false)}
                onConfirmed={revertToEggDefault}
                loading={loading}
            >
                <div className='space-y-3'>
                    <p>
                        This will revert your server&apos;s Docker image back to the egg&apos;s default specification.
                    </p>
                    <div className='bg-linear-to-b from-amber-500/10 to-amber-600/5 border border-amber-500/20 rounded-xl p-3'>
                        <p className='text-sm text-amber-200'>
                            <span className='font-medium'>⚠️ Warning:</span> You will not be able to set a custom image
                            back without contacting support.
                        </p>
                    </div>
                    <p className='text-sm text-neutral-400'>Are you sure you want to continue?</p>
                </div>
            </Dialog.Confirm>
            <div className='space-y-6'>
                {!embedded && (
                    <MainPageHeader direction='column' title='Startup Settings'>
                        <p className='text-sm text-neutral-400 leading-relaxed'>
                            Configure how your server starts up. These settings control the startup command and
                            environment variables.
                        </p>
                    </MainPageHeader>
                )}

                <div className='space-y-6'>
                    <div className='space-y-4'>
                        {/* Docker Image — its own full-width row */}
                        <div className='space-y-2'>
                            <label className='block text-sm font-semibold text-zinc-100'>Docker Image</label>
                            {Object.keys(data.dockerImages).length > 1 && !isCustomImage ? (
                                <>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild disabled={loading}>
                                            <button className='group w-full flex items-center justify-between gap-3 text-sm px-4 py-3 rounded-lg bg-[#ffffff0d] border border-[#ffffff15] hover:bg-[#ffffff14] hover:border-[#ffffff25] data-[state=open]:bg-[#ffffff14] data-[state=open]:border-brand transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed min-h-[2.75rem]'>
                                                <span className='truncate text-left font-medium text-zinc-100'>
                                                    {Object.keys(data.dockerImages).find(
                                                        (key) => data.dockerImages[key] === variables.dockerImage,
                                                    ) || variables.dockerImage}
                                                </span>
                                                <ChevronDown
                                                    width={16}
                                                    height={16}
                                                    fill='currentColor'
                                                    className='flex-shrink-0 text-zinc-400 transition-transform duration-200 group-data-[state=open]:rotate-180'
                                                />
                                            </button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            className='[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                                            sideOffset={6}
                                        >
                                            {Object.keys(data.dockerImages).map((key) => {
                                                const value = data.dockerImages[key] as string;
                                                const selected = value === variables.dockerImage;
                                                return (
                                                    <DropdownMenuItem
                                                        key={value}
                                                        onClick={() => updateSelectedDockerImage(value)}
                                                        className={`flex items-center justify-between gap-3 cursor-pointer rounded-md px-2.5 py-2 font-medium focus:bg-[#ffffff10]! ${
                                                            selected ? 'text-zinc-100' : 'text-zinc-300'
                                                        }`}
                                                    >
                                                        <span className='truncate'>{key}</span>
                                                        {selected && (
                                                            <Check
                                                                width={15}
                                                                height={15}
                                                                fill='currentColor'
                                                                className='shrink-0 text-brand'
                                                            />
                                                        )}
                                                    </DropdownMenuItem>
                                                );
                                            })}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </>
                            ) : (
                                <div className='bg-[#181818] border border-[#ffffff14] rounded-lg px-4 py-3 overflow-auto min-h-[2.75rem] flex items-center'>
                                    <span
                                        className='text-sm font-mono break-all text-zinc-100'
                                        style={{
                                            wordBreak: 'break-all',
                                            overflowWrap: 'break-word',
                                            whiteSpace: 'pre-wrap',
                                        }}
                                    >
                                        {Object.keys(data.dockerImages).find(
                                            (key) => data.dockerImages[key] === variables.dockerImage,
                                        ) || variables.dockerImage}
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Startup + Processed command, side by side at equal heights */}
                        <div className='grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch'>
                            <div className='flex flex-col space-y-2'>
                                <div className='flex items-center justify-between'>
                                    <label className='text-sm font-semibold text-zinc-100'>Startup Command</label>
                                    {canEditCommand && (
                                        <button
                                            type='button'
                                            onClick={restoreDefaultCommand}
                                            disabled={commandLoading}
                                            className='text-xs text-brand hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
                                        >
                                            Restore default
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    className='w-full flex-1 font-mono text-sm bg-[#181818] border border-[#ffffff14] rounded-lg px-4 py-3 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-brand transition-colors min-h-[2.75rem] disabled:opacity-60 disabled:cursor-not-allowed'
                                    value={commandValue}
                                    onChange={(e) => handleCommandChange(e.target.value)}
                                    placeholder='java -Xms128M -jar {{SERVER_JARFILE}}'
                                    disabled={!canEditCommand}
                                    style={{
                                        wordBreak: 'break-all',
                                        overflowWrap: 'break-word',
                                        whiteSpace: 'pre-wrap',
                                    }}
                                />
                            </div>
                            <div className='flex flex-col space-y-2'>
                                <div className='flex items-center gap-2'>
                                    <label className='text-sm font-semibold text-zinc-100'>Processed Command</label>
                                    <span className='text-[10px] text-zinc-500 uppercase tracking-wide'>Read-only</span>
                                </div>
                                <div className='flex-1 font-mono bg-[#ffffff05] border border-[#ffffff08] rounded-lg px-4 py-3 text-sm overflow-auto min-h-[2.75rem]'>
                                    <span
                                        className='break-all text-neutral-300'
                                        style={{
                                            wordBreak: 'break-all',
                                            overflowWrap: 'break-word',
                                            whiteSpace: 'pre-wrap',
                                        }}
                                    >
                                        {liveProcessedCommand || data.invocation}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Custom image notice (when admin set a non-egg image) */}
                    {isCustomImage && (
                        <div className='bg-linear-to-b from-amber-500/10 to-amber-600/5 border border-amber-500/20 rounded-xl p-3 sm:p-4'>
                            <div className='flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3'>
                                <div className='flex-1'>
                                    <p className='text-sm text-amber-200'>
                                        <span className='font-medium'>Notice:</span> This server&apos;s Docker image has
                                        been manually set by an administrator and cannot be changed through this
                                        interface.
                                    </p>
                                    {canEditDockerImage && (
                                        <p className='text-xs text-amber-300/80 mt-2'>
                                            You can revert to the egg&apos;s default image, but you won&apos;t be able
                                            to set it back without contacting support.
                                        </p>
                                    )}
                                </div>
                                {canEditDockerImage && (
                                    <div className='flex-shrink-0'>
                                        <ActionButton
                                            variant='secondary'
                                            size='sm'
                                            onClick={() => setRevertModalVisible(true)}
                                            disabled={loading}
                                            className='w-full sm:w-auto text-amber-200 bg-linear-to-b from-amber-600/20 to-amber-700/20 border-amber-500/40 hover:from-amber-500/30 hover:to-amber-600/30 hover:border-amber-500/60 hover:text-amber-100'
                                        >
                                            Revert to Default
                                        </ActionButton>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {serverVariables &&
                    (embedded ? (
                        <section className='border-t border-[#ffffff0d] pt-5'>
                            <h3 className='mb-4 text-base font-semibold tracking-tight text-zinc-100'>
                                Server Variables
                            </h3>
                            {serverVariables}
                        </section>
                    ) : (
                        <TitledGreyBox title={'Server Variables'}>{serverVariables}</TitledGreyBox>
                    ))}

                {data && data.variables.length > 0 && (
                    <details className='group'>
                        <summary className='text-xs text-zinc-500 cursor-pointer hover:text-zinc-300 select-none inline-flex items-center gap-1'>
                            <ChevronDown
                                width={12}
                                height={12}
                                fill='currentColor'
                                className='transition-transform group-open:rotate-0 -rotate-90'
                            />
                            Show built-in variables
                        </summary>
                        <div className='mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs'>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_MEMORY</span>
                                <CopyOnClick text={server?.limits?.memory || '—'}>
                                    <span className='text-zinc-200 font-mono'>{server?.limits?.memory || '—'}</span>
                                </CopyOnClick>
                            </div>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_IP</span>
                                <CopyOnClick text={server?.allocations?.find((a) => a.isDefault)?.ip || '—'}>
                                    <span className='text-zinc-200 font-mono'>
                                        {server?.allocations?.find((a) => a.isDefault)?.ip || '—'}
                                    </span>
                                </CopyOnClick>
                            </div>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_PORT</span>
                                <CopyOnClick text={server?.allocations?.find((a) => a.isDefault)?.port || '—'}>
                                    <span className='text-zinc-200 font-mono'>
                                        {server?.allocations?.find((a) => a.isDefault)?.port || '—'}
                                    </span>
                                </CopyOnClick>
                            </div>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_UUID</span>
                                <CopyOnClick text={uuid}>
                                    <span className='text-zinc-200 font-mono text-xs truncate'>{uuid}</span>
                                </CopyOnClick>
                            </div>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_NAME</span>
                                <CopyOnClick text={server?.name || '—'}>
                                    <span className='text-zinc-200 font-mono truncate'>{server?.name || '—'}</span>
                                </CopyOnClick>
                            </div>
                            <div className='flex justify-between items-center gap-2 py-2 px-3 bg-[#ffffff06] rounded border border-[#ffffff08]'>
                                <span className='font-mono text-zinc-400'>SERVER_CPU</span>
                                <CopyOnClick text={server?.limits?.cpu || '—'}>
                                    <span className='text-zinc-200 font-mono'>{server?.limits?.cpu || '—'}</span>
                                </CopyOnClick>
                            </div>
                        </div>
                    </details>
                )}
            </div>
        </StartupWrapper>
    );
};

export default StartupContainer;

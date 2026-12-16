// Modified by Crabodactyl.
import { Box, ChevronDown, Code, Lock, TriangleExclamation } from '@gravity-ui/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import isEqual from 'react-fast-compare';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';
import ConfirmationModal from '@/components/elements/ConfirmationModal';
import CopyOnClick from '@/components/elements/CopyOnClick';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import { SAVED_INDICATOR_DURATION, SaveState } from '@/components/elements/SaveIndicator';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import { Switch } from '@/components/elements/SwitchV2';
import TitledGreyBox from '@/components/elements/TitledGreyBox';
import OperationProgressModal from '@/components/server/operations/OperationProgressModal';
import { SoftwareSkeleton } from '@/components/server/settings/SettingsSkeletons';
import SoftwareStepper from '@/components/server/shell/SoftwareStepper';

import { httpErrorToHuman } from '@/api/http';
import getNests from '@/api/nests/getNests';
import applyEggChange from '@/api/server/applyEggChange';
import previewEggChange, { EggPreview } from '@/api/server/previewEggChange';
import { ServerOperation } from '@/api/server/serverOperations';
import getServerBackups from '@/api/swr/getServerBackups';
import getServerStartup from '@/api/swr/getServerStartup';

import { ServerContext } from '@/state/server';

import { useDeepCompareEffect } from '@/plugins/useDeepCompareEffect';
import { usePermissions } from '@/plugins/usePermissions';

interface Egg {
    object: string;
    attributes: {
        id: number;
        uuid: string;
        name: string;
        description: string;
    };
}

interface Nest {
    object: string;
    attributes: {
        id: number;
        uuid: string;
        author: string;
        name: string;
        description: string;
        created_at: string;
        updated_at: string;
        relationships: {
            eggs: {
                object: string;
                data: Egg[];
            };
        };
    };
}

const MAX_DESCRIPTION_LENGTH = 150;
const hidden_nest_prefix = '!';
const blank_egg_prefix = '@';

type FlowStep = 'overview' | 'select-game' | 'select-software' | 'configure' | 'review';

// Laravel-style validation function
const validateEnvironmentVariables = (variables: any[], pendingVariables: Record<string, string>): string[] => {
    const errors: string[] = [];

    variables.forEach((variable) => {
        if (!variable.user_editable) return; // Skip non-editable variables

        const value = pendingVariables[variable.env_variable] || '';
        const rules = variable.rules || '';
        const ruleArray = rules
            .split('|')
            .map((rule) => rule.trim())
            .filter((rule) => rule.length > 0);

        // Check if variable is required (backend automatically adds nullable if not present)
        const isRequired = ruleArray.includes('required');
        const isNullable = ruleArray.includes('nullable') || !isRequired;

        // If required and empty/null
        if (isRequired && (!value || value.trim() === '')) {
            errors.push(`${variable.name} is required.`);
            return;
        }

        // If nullable and empty, skip other validations
        if (isNullable && (!value || value.trim() === '')) {
            return;
        }

        // Validate each rule
        ruleArray.forEach((rule) => {
            const [ruleName, ruleValue] = rule.split(':');

            switch (ruleName) {
                case 'string':
                    if (typeof value !== 'string') {
                        errors.push(`${variable.name} must be a string.`);
                    }
                    break;

                case 'integer':
                case 'numeric':
                    if (value && isNaN(Number(value))) {
                        errors.push(`${variable.name} must be a number.`);
                    }
                    break;

                case 'boolean': {
                    const boolValues = ['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'];
                    if (value && !boolValues.includes(value.toLowerCase())) {
                        errors.push(`${variable.name} must be true or false.`);
                    }
                    break;
                }

                case 'min': {
                    if (ruleValue && value) {
                        const minValue = parseInt(ruleValue);
                        if (value.length < minValue) {
                            errors.push(`${variable.name} must be at least ${minValue} characters.`);
                        }
                    }
                    break;
                }

                case 'max': {
                    if (ruleValue && value) {
                        const maxValue = parseInt(ruleValue);
                        if (value.length > maxValue) {
                            errors.push(`${variable.name} may not be greater than ${maxValue} characters.`);
                        }
                    }
                    break;
                }

                case 'between': {
                    if (ruleValue && value) {
                        const [min, max] = ruleValue.split(',').map((v) => parseInt(v.trim()));
                        if (value.length < min || value.length > max) {
                            errors.push(`${variable.name} must be between ${min} and ${max} characters.`);
                        }
                    }
                    break;
                }

                case 'in': {
                    if (ruleValue && value) {
                        const allowedValues = ruleValue.split(',').map((v) => v.trim());
                        if (!allowedValues.includes(value)) {
                            errors.push(`${variable.name} must be one of: ${allowedValues.join(', ')}.`);
                        }
                    }
                    break;
                }

                case 'regex': {
                    if (ruleValue && value) {
                        try {
                            // Handle Laravel regex format: regex:/pattern/flags
                            const regexMatch = ruleValue.match(/^\/(.+)\/([gimuy]*)$/);
                            if (regexMatch) {
                                const regex = new RegExp(regexMatch[1], regexMatch[2]);
                                if (!regex.test(value)) {
                                    errors.push(`${variable.name} format is invalid.`);
                                }
                            }
                        } catch (e) {
                            // Invalid regex - skip validation
                        }
                    }
                    break;
                }

                case 'alpha':
                    if (value && !/^[a-zA-Z]+$/.test(value)) {
                        errors.push(`${variable.name} may only contain letters.`);
                    }
                    break;

                case 'alpha_num':
                    if (value && !/^[a-zA-Z0-9]+$/.test(value)) {
                        errors.push(`${variable.name} may only contain letters and numbers.`);
                    }
                    break;

                case 'alpha_dash':
                    if (value && !/^[a-zA-Z0-9_-]+$/.test(value)) {
                        errors.push(`${variable.name} may only contain letters, numbers, dashes and underscores.`);
                    }
                    break;

                case 'url':
                    if (value) {
                        try {
                            new URL(value);
                        } catch {
                            errors.push(`${variable.name} must be a valid URL.`);
                        }
                    }
                    break;

                case 'email':
                    if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
                        errors.push(`${variable.name} must be a valid email address.`);
                    }
                    break;

                case 'ip': {
                    if (value) {
                        const ipRegex =
                            /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
                        if (!ipRegex.test(value)) {
                            errors.push(`${variable.name} must be a valid IP address.`);
                        }
                    }
                    break;
                }

                // Skip validation rules that don't apply to frontend
                case 'required':
                case 'nullable':
                case 'sometimes':
                    break;

                default:
                    // Unknown rule - log for debugging but don't error
                    if (
                        process.env.NODE_ENV === 'development' &&
                        !['string', 'array', 'file', 'image'].includes(ruleName)
                    ) {
                        console.warn(`Unknown validation rule: ${ruleName} for variable ${variable.name}`);
                    }
                    break;
            }
        });
    });

    return errors;
};

/**
 * Chrome-free wrapper used when the container is embedded as a section of the
 * Settings page instead of rendered as its own route. Top-level so React keeps
 * a stable component identity across renders.
 */
const SoftwareWrapper = ({ embedded, children }: { embedded: boolean; children: React.ReactNode }) =>
    embedded ? (
        <div className='space-y-6'>{children}</div>
    ) : (
        <ServerContentBlock title='Software Management'>{children}</ServerContentBlock>
    );

const WizardSection = ({
    embedded,
    title,
    children,
}: {
    embedded: boolean;
    title: React.ReactNode;
    children: React.ReactNode;
}) =>
    embedded ? (
        <section>
            <h3 className='mb-3 text-base font-semibold tracking-tight text-zinc-100'>{title}</h3>
            {children}
        </section>
    ) : (
        <TitledGreyBox title={title}>{children}</TitledGreyBox>
    );

interface Props {
    embedded?: boolean;
    onSaveStateChange?: (state: SaveState) => void;
}

const SoftwareContainer = ({ embedded = false, onSaveStateChange }: Props) => {
    const serverData = ServerContext.useStoreState((state) => state.server.data);
    const uuid = serverData?.uuid;
    const [nests, setNests] = useState<Nest[]>();
    //const eggs = nests?.reduce(
    //    (eggArray, nest) => [...eggArray, ...nest.attributes.relationships.eggs.data],
    //    [] as Egg[],
    //);
    const currentEgg = serverData?.egg;
    //const originalEgg = currentEgg;
    const currentEggName = useMemo(() => {
        // Don't attempt calculation until both nests data and currentEgg are available
        if (!nests || !currentEgg) {
            return undefined;
        }

        const foundNest = nests.find((nest) =>
            nest?.attributes?.relationships?.eggs?.data?.find((egg) => egg?.attributes?.uuid === currentEgg),
        );

        return foundNest?.attributes?.relationships?.eggs?.data?.find((egg) => egg?.attributes?.uuid === currentEgg)
            ?.attributes?.name;
    }, [nests, currentEgg]);
    const backupLimit = serverData?.featureLimits.backups;
    const [canEditCommand, canEditImage, canEditVariables, canCreateBackup, canWipeFiles] = usePermissions([
        'startup.command',
        'startup.docker-image',
        'startup.update',
        'backup.create',
        'file.delete',
    ]);

    const { data: backups } = getServerBackups();
    const setServerFromState = ServerContext.useStoreActions((actions) => actions.server.setServerFromState);

    // Flow state
    const [currentStep, setCurrentStep] = useState<FlowStep>('overview');
    const [isLoading, setIsLoading] = useState(false);
    const [selectedNest, setSelectedNest] = useState<Nest | null>(null);
    const [selectedEgg, setSelectedEgg] = useState<Egg | null>(null);
    const [eggPreview, setEggPreview] = useState<EggPreview | null>(null);
    const [pendingVariables, setPendingVariables] = useState<Record<string, string>>({});
    const [variableErrors, setVariableErrors] = useState<Record<string, string>>({});
    const [currentOperationId, setCurrentOperationId] = useState<string | null>(null);
    const [showOperationModal, setShowOperationModal] = useState(false);
    const [showWipeConfirmation, setShowWipeConfirmation] = useState(false);
    const [wipeCountdown, setWipeCountdown] = useState(5);
    const [wipeLoading, setWipeLoading] = useState(false);
    const [shiftPressed, setShiftPressed] = useState(false);
    const savedIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const reportSaveState = (state: SaveState) => {
        if (savedIndicatorTimerRef.current) {
            clearTimeout(savedIndicatorTimerRef.current);
            savedIndicatorTimerRef.current = null;
        }

        onSaveStateChange?.(state);

        if (state === 'saved') {
            savedIndicatorTimerRef.current = setTimeout(() => {
                onSaveStateChange?.('idle');
                savedIndicatorTimerRef.current = null;
            }, SAVED_INDICATOR_DURATION);
        }
    };

    useEffect(
        () => () => {
            if (savedIndicatorTimerRef.current) clearTimeout(savedIndicatorTimerRef.current);
            onSaveStateChange?.('idle');
        },
        [onSaveStateChange],
    );

    // Configuration options
    const [shouldBackup, setShouldBackup] = useState(false);
    const [shouldWipe, setShouldWipe] = useState(false);
    const [showFullDescriptions, setShowFullDescriptions] = useState<Record<string, boolean>>({});

    // Startup and Docker configuration
    const [customStartup, setCustomStartup] = useState('');
    const [selectedDockerImage, setSelectedDockerImage] = useState('');

    // Data loading
    useEffect(() => {
        const fetchData = async () => {
            const data = await getNests();
            setNests(data);
        };
        fetchData();
    }, []);

    const variables = ServerContext.useStoreState(
        ({ server }) => ({
            variables: server.data?.variables || [],
            invocation: server.data?.invocation || '',
            dockerImage: server.data?.dockerImage || '',
        }),
        isEqual,
    );

    const { data, mutate } = getServerStartup(uuid || '', {
        ...variables,
        dockerImages: { [variables.dockerImage]: variables.dockerImage },
        rawStartupCommand: variables.invocation,
    });

    useDeepCompareEffect(() => {
        if (!data) return;
        setServerFromState((s) => ({
            ...s,
            invocation: data.invocation,
            variables: data.variables,
        }));
    }, [data]);

    // Initialize backup setting based on limits
    useEffect(() => {
        if (backups) {
            // null = unlimited, 0 = disabled, positive number = cap
            setShouldBackup(
                canCreateBackup && backupLimit !== 0 && (backupLimit === null || backups.backupCount < backupLimit),
            );
        }
    }, [backups, backupLimit, canCreateBackup]);

    // Countdown effect for wipe confirmation modal
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (showWipeConfirmation && wipeCountdown > 0) {
            interval = setInterval(() => {
                setWipeCountdown((prev) => prev - 1);
            }, 1000);
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [showWipeConfirmation, wipeCountdown]);

    // Reset countdown when wipe confirmation modal opens
    useEffect(() => {
        if (showWipeConfirmation) {
            setWipeCountdown(5);
        }
    }, [showWipeConfirmation]);

    const handleKeyDown = (event) => {
        if (event.shiftKey) setShiftPressed(true);
    };

    const handleKeyUp = (event) => {
        if (!event.shiftKey) setShiftPressed(false);
    };

    useEffect(() => {
        document.addEventListener('keydown', handleKeyDown);
        document.addEventListener('keyup', handleKeyUp);

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.removeEventListener('keyup', handleKeyUp);
        };
    });

    // Flow control functions
    const resetFlow = () => {
        setCurrentStep('overview');
        setSelectedNest(null);
        setSelectedEgg(null);
        setEggPreview(null);
        setPendingVariables({});
        setVariableErrors({});
        setShouldBackup(
            canCreateBackup && backupLimit !== 0 && (backupLimit === null || (backups?.backupCount || 0) < backupLimit),
        );
        setShouldWipe(false);
        setCustomStartup('');
        setSelectedDockerImage('');
    };

    const handleNestSelection = (nest: Nest) => {
        setSelectedNest(nest);
        setSelectedEgg(null);
        setEggPreview(null);
        setPendingVariables({});
        setVariableErrors({});
        setCustomStartup('');
        setSelectedDockerImage('');
        setCurrentStep('select-software');
    };

    const handleEggSelection = async (egg: Egg) => {
        if (!selectedNest || !uuid) return;

        setIsLoading(true);
        setSelectedEgg(egg);

        try {
            const preview = await previewEggChange(uuid, egg.attributes.id, selectedNest.attributes.id);
            setEggPreview(preview);

            // Initialize variables with current values or defaults
            const initialVariables: Record<string, string> = {};
            preview.variables.forEach((variable) => {
                const existingVar = data?.variables.find((v) => v.envVariable === variable.env_variable);
                initialVariables[variable.env_variable] = existingVar?.serverValue || variable.default_value || '';
            });
            setPendingVariables(initialVariables);

            // Set default startup command and docker image
            setCustomStartup(preview.egg.startup);

            // Automatically select the default docker image if available
            // Backend returns: {"Display Name": "actual/image:tag"}
            const availableDisplayNames = Object.keys(preview.docker_images || {});
            if (preview.default_docker_image && availableDisplayNames.includes(preview.default_docker_image)) {
                setSelectedDockerImage(preview.default_docker_image);
            } else if (availableDisplayNames.length > 0 && availableDisplayNames[0]) {
                setSelectedDockerImage(availableDisplayNames[0]);
            }

            setCurrentStep('configure');
        } catch (error) {
            console.error(error);
            toast.error(httpErrorToHuman(error));
        } finally {
            setIsLoading(false);
        }
    };

    const handleVariableChange = (envVariable: string, value: string) => {
        setPendingVariables((prev) => ({ ...prev, [envVariable]: value }));

        // Validate this specific variable in real-time and update errors
        if (eggPreview) {
            const variable = eggPreview.variables.find((v) => v.env_variable === envVariable);
            if (variable) {
                const errors = validateEnvironmentVariables([variable], { [envVariable]: value });
                setVariableErrors((prev) => {
                    const newErrors = { ...prev };
                    if (errors.length > 0 && errors[0]) {
                        newErrors[envVariable] = errors[0];
                    } else {
                        delete newErrors[envVariable];
                    }
                    return newErrors;
                });
            }
        }
    };

    const proceedToReview = () => {
        setCurrentStep('review');
    };

    const applyChanges = async () => {
        if (!selectedEgg || !selectedNest || !eggPreview) return;

        // Show final confirmation if wipe files is selected without backup
        if (canWipeFiles && shouldWipe && !(canCreateBackup && shouldBackup)) {
            setShowWipeConfirmation(true);
            return;
        }

        // Proceed with the operation
        executeApplyChanges();
    };

    const executeApplyChanges = async () => {
        if (!selectedEgg || !selectedNest || !eggPreview || !uuid) return;

        setIsLoading(true);
        reportSaveState('saving');

        try {
            // Validate all variables using Laravel-style validation rules
            const validationErrors = canEditVariables
                ? validateEnvironmentVariables(eggPreview.variables, pendingVariables)
                : [];

            if (validationErrors.length > 0) {
                throw new Error(`Validation failed:\n${validationErrors.join('\n')}`);
            }

            // Convert display name back to actual image for backend
            const actualDockerImage =
                selectedDockerImage && eggPreview.docker_images
                    ? eggPreview.docker_images[selectedDockerImage]
                    : eggPreview.default_docker_image && eggPreview.docker_images
                      ? eggPreview.docker_images[eggPreview.default_docker_image]
                      : '';

            // Filter out empty environment variables to prevent validation issues
            const filteredEnvironment: Record<string, string> = {};
            if (canEditVariables) {
                for (const variable of eggPreview.variables) {
                    const value = pendingVariables[variable.env_variable];
                    if (variable.user_editable && value?.trim()) {
                        filteredEnvironment[variable.env_variable] = value;
                    }
                }
            }

            const response = await applyEggChange(uuid, {
                egg_id: selectedEgg.attributes.id,
                nest_id: selectedNest.attributes.id,
                docker_image: canEditImage && actualDockerImage ? actualDockerImage : undefined,
                startup_command: canEditCommand && customStartup.trim() ? customStartup : undefined,
                environment: filteredEnvironment,
                should_backup: canCreateBackup && shouldBackup,
                should_wipe: canWipeFiles && shouldWipe,
            });

            setCurrentOperationId(response.operation_id);

            setShowOperationModal(true);

            toast.success('Software change operation started successfully');

            resetFlow();
        } catch (error) {
            console.error('Failed to start egg change operation:', error);
            toast.error(httpErrorToHuman(error));
            reportSaveState('error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleWipeConfirm = () => {
        setShowWipeConfirmation(false);
        setWipeLoading(true);
        executeApplyChanges().finally(() => setWipeLoading(false));
    };

    const handleOperationComplete = (operation: ServerOperation) => {
        if (operation.is_completed) {
            toast.success('Your software configuration has been applied successfully');
            reportSaveState('saved');

            // Refresh server data to reflect changes
            mutate();
        } else if (operation.has_failed) {
            toast.error(operation.message || 'The software configuration change failed');
            reportSaveState('error');
        }
    };

    const handleOperationError = (error: Error) => {
        toast.error(error.message || 'An error occurred while monitoring the operation');
        reportSaveState('error');
    };

    const closeOperationModal = () => {
        setShowOperationModal(false);
        setCurrentOperationId(null);
    };

    const toggleDescription = (id: string) => {
        setShowFullDescriptions((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const renderDescription = (description: string, id: string) => {
        const isLong = description.length > MAX_DESCRIPTION_LENGTH;
        const showFull = showFullDescriptions[id];

        // Note: this <p> renders inside parent card <button> elements, so
        // toggle clicks must stop propagation or they bubble up and trigger
        // the parent's onClick (selecting the nest/egg).
        const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            e.preventDefault();
            toggleDescription(id);
        };

        return (
            <p className='text-sm text-neutral-400 leading-relaxed'>
                {isLong && !showFull ? (
                    <>
                        {description.slice(0, MAX_DESCRIPTION_LENGTH)}...{' '}
                        <button
                            type='button'
                            onClick={handleToggle}
                            className='text-brand hover:underline font-medium cursor-pointer'
                        >
                            Show more
                        </button>
                    </>
                ) : (
                    <>
                        {description}
                        {isLong && (
                            <>
                                {' '}
                                <button
                                    type='button'
                                    onClick={handleToggle}
                                    className='text-brand hover:underline font-medium cursor-pointer'
                                >
                                    Show less
                                </button>
                            </>
                        )}
                    </>
                )}
            </p>
        );
    };

    const renderOverview = () => (
        <div
            className={
                embedded
                    ? 'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4'
                    : 'bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'
            }
        >
            {!embedded && (
                <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
                    <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Current Software</h3>
                </div>
            )}
            <div
                className={
                    embedded
                        ? 'contents'
                        : 'px-5 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4'
                }
            >
                <div className='flex items-center gap-3 min-w-0 flex-1'>
                    <div className='shrink-0 w-10 h-10 rounded-md bg-[#ffffff09] flex items-center justify-center text-zinc-300'>
                        <Box width={18} height={18} fill='currentColor' />
                    </div>
                    <div className='min-w-0 flex-1'>
                        {currentEggName ? (
                            currentEggName.includes(blank_egg_prefix) ? (
                                <p className='text-amber-300 font-semibold text-sm sm:text-base'>
                                    No software selected
                                </p>
                            ) : (
                                <p className='text-zinc-100 font-semibold text-sm sm:text-base truncate'>
                                    {currentEggName}
                                </p>
                            )
                        ) : (
                            <div className='flex items-center gap-2'>
                                <Spinner size='small' />
                                <span className='text-zinc-400 text-sm'>Loading…</span>
                            </div>
                        )}
                        <p className='text-xs text-zinc-400 leading-relaxed mt-0.5'>
                            Change the game or software running on this server
                        </p>
                    </div>
                </div>
                <div className='shrink-0 w-full sm:w-auto'>
                    <ActionButton
                        variant='primary'
                        size='sm'
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setCurrentStep('select-game');
                        }}
                        className='w-full sm:w-auto'
                        disabled={isLoading}
                    >
                        {isLoading && <Spinner size='small' isWhite />}
                        Change software
                    </ActionButton>
                </div>
            </div>
        </div>
    );

    const renderGameSelection = () => (
        <WizardSection embedded={embedded} title='Select Category'>
            <div className='space-y-3'>
                <p className='text-sm text-neutral-400'>Choose the type of game or software you want to run</p>

                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3'>
                    {nests?.map((nest) =>
                        nest?.attributes?.name?.includes(hidden_nest_prefix) ? null : (
                            <button
                                key={nest?.attributes?.uuid}
                                onClick={() => handleNestSelection(nest)}
                                className='cursor-pointer touch-manipulation rounded-lg border border-[#ffffff12] bg-[#ffffff05] p-3.5 text-left transition-colors duration-150 hover:border-[#ffffff24] hover:bg-[#ffffff08]'
                            >
                                <h3 className='mb-1 font-semibold text-neutral-200'>{nest?.attributes?.name}</h3>
                                {renderDescription(
                                    nest?.attributes?.description || '',
                                    `nest-${nest?.attributes?.uuid}`,
                                )}
                            </button>
                        ),
                    )}
                </div>

                <div className='flex justify-start pt-2'>
                    <ActionButton
                        variant='secondary'
                        size='sm'
                        onClick={() => setCurrentStep('overview')}
                        className='w-full sm:w-auto'
                    >
                        Back to Overview
                    </ActionButton>
                </div>
            </div>
        </WizardSection>
    );

    const renderSoftwareSelection = () => (
        <WizardSection embedded={embedded} title={`Select Software — ${selectedNest?.attributes.name}`}>
            <div className='space-y-3'>
                <p className='text-sm text-neutral-400'>Choose the specific software version for your server</p>

                {isLoading ? (
                    <div className='flex items-center justify-center py-16'>
                        <div className='flex flex-col items-center text-center'>
                            <Spinner size='large' />
                            <p className='text-neutral-400 mt-4'>Loading software options...</p>
                        </div>
                    </div>
                ) : (
                    <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
                        {selectedNest?.attributes?.relationships?.eggs?.data?.map((egg) => (
                            <button
                                key={egg.attributes.uuid}
                                onClick={() => handleEggSelection(egg)}
                                disabled={isLoading}
                                className='cursor-pointer touch-manipulation rounded-lg border border-[#ffffff12] bg-[#ffffff05] p-3.5 text-left transition-colors duration-150 hover:border-[#ffffff24] hover:bg-[#ffffff08] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-[#ffffff12]'
                            >
                                <div className='flex items-center gap-2 mb-2'>
                                    {isLoading && selectedEgg?.attributes?.uuid === egg?.attributes?.uuid && (
                                        <Spinner size='small' />
                                    )}
                                    <h3 className='font-semibold text-neutral-200 text-sm sm:text-base'>
                                        {egg?.attributes?.name}
                                    </h3>
                                </div>
                                {renderDescription(egg?.attributes?.description || '', `egg-${egg?.attributes?.uuid}`)}
                            </button>
                        ))}
                    </div>
                )}

                <div className='flex flex-col justify-between gap-3 pt-2 sm:flex-row'>
                    <ActionButton
                        variant='secondary'
                        size='sm'
                        onClick={() => setCurrentStep('select-game')}
                        className='w-full sm:w-auto'
                    >
                        Back to Games
                    </ActionButton>
                    <ActionButton
                        variant='secondary'
                        size='sm'
                        onClick={() => setCurrentStep('overview')}
                        className='w-full sm:w-auto'
                    >
                        Cancel
                    </ActionButton>
                </div>
            </div>
        </WizardSection>
    );

    const renderConfiguration = () => (
        <div className='space-y-6'>
            <WizardSection embedded={embedded} title={`Configure ${selectedEgg?.attributes.name}`}>
                {eggPreview && (
                    <div className='space-y-6'>
                        {/* Top row: Startup Command (wide) + Docker Image (narrow) */}
                        <div className='grid grid-cols-1 lg:grid-cols-3 gap-4 items-start'>
                            <div className='lg:col-span-2 space-y-2'>
                                <label className='block text-sm font-semibold text-zinc-100'>Startup Command</label>
                                <textarea
                                    value={customStartup}
                                    readOnly={!canEditCommand}
                                    onChange={(e) => setCustomStartup(e.target.value)}
                                    placeholder='Enter custom startup command...'
                                    rows={1}
                                    className='w-full font-mono text-sm bg-[#181818] border border-[#ffffff14] rounded-lg px-4 py-3 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-brand transition-colors resize-y min-h-[2.75rem]'
                                    style={{
                                        wordBreak: 'break-all',
                                        overflowWrap: 'break-word',
                                        whiteSpace: 'pre-wrap',
                                    }}
                                />
                                <p className='text-xs text-zinc-500'>
                                    Use variables like{' '}
                                    {eggPreview.variables
                                        .map((v) => `{{${v.env_variable}}}`)
                                        .slice(0, 3)
                                        .join(', ')}
                                    {eggPreview.variables.length > 3 && ', etc.'}
                                </p>
                            </div>
                            <div className='space-y-2'>
                                <label className='block text-sm font-semibold text-zinc-100'>Docker Image</label>
                                {canEditImage &&
                                eggPreview.docker_images &&
                                Object.keys(eggPreview.docker_images).length > 1 ? (
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <button className='w-full flex items-center justify-between gap-3 font-medium text-sm px-4 py-3 rounded-lg bg-[#181818] border border-[#ffffff14] hover:border-[#ffffff25] transition-colors cursor-pointer min-h-[2.75rem]'>
                                                <span className='truncate text-left font-mono text-zinc-100'>
                                                    {selectedDockerImage || 'Select image...'}
                                                </span>
                                                <ChevronDown
                                                    width={16}
                                                    height={16}
                                                    fill='currentColor'
                                                    className='flex-shrink-0 opacity-60'
                                                />
                                            </button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            className='[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                                            sideOffset={6}
                                        >
                                            <DropdownMenuRadioGroup
                                                value={selectedDockerImage}
                                                onValueChange={setSelectedDockerImage}
                                            >
                                                {Object.keys(eggPreview.docker_images).map((displayName) => (
                                                    <DropdownMenuRadioItem
                                                        key={displayName}
                                                        value={displayName}
                                                        className='cursor-pointer'
                                                    >
                                                        {displayName}
                                                    </DropdownMenuRadioItem>
                                                ))}
                                            </DropdownMenuRadioGroup>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                ) : (
                                    <div className='bg-[#181818] border border-[#ffffff14] rounded-lg px-4 py-3 overflow-auto min-h-[2.75rem] flex items-center'>
                                        <span className='text-sm font-mono break-all text-zinc-100'>
                                            {(eggPreview.docker_images && Object.keys(eggPreview.docker_images)[0]) ||
                                                'Default Image'}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Environment Variables */}
                        {eggPreview.variables.length > 0 && (
                            <div className='space-y-3'>
                                <h3 className='text-base font-semibold tracking-tight text-zinc-100'>
                                    Server Variables
                                </h3>
                                <div className='grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2'>
                                    {eggPreview.variables.map((variable) => {
                                        const rules = (variable.rules || '').split('|').map((r) => r.trim());
                                        const useSwitch = rules.some(
                                            (v) =>
                                                v === 'boolean' ||
                                                v === 'in:0,1' ||
                                                v === 'in:1,0' ||
                                                v === 'in:true,false' ||
                                                v === 'in:false,true',
                                        );
                                        const isStringSwitch = rules.includes('string');
                                        const selectValues =
                                            rules
                                                .find((v) => v.startsWith('in:'))
                                                ?.replace('in:', '')
                                                .split(',') || [];
                                        const isSelectable = selectValues.length > 0 && !useSwitch;
                                        const value = pendingVariables[variable.env_variable] || '';
                                        const editable = canEditVariables && variable.user_editable;
                                        const error = variableErrors[variable.env_variable];

                                        return (
                                            <div
                                                key={variable.env_variable}
                                                className='flex flex-col gap-3 bg-[#181818] border-[1px] border-[#ffffff14] p-4 rounded-xl hover:border-[#ffffff25] transition-colors'
                                            >
                                                <div className='flex items-start justify-between gap-3'>
                                                    <div className='flex items-center gap-2 min-w-0'>
                                                        {!editable && (
                                                            <Lock
                                                                width={14}
                                                                height={14}
                                                                fill='currentColor'
                                                                className='text-zinc-500 shrink-0'
                                                            />
                                                        )}
                                                        <span className='text-sm font-semibold text-zinc-100 break-words'>
                                                            {variable.name}
                                                        </span>
                                                    </div>
                                                    <CopyOnClick text={`{{${variable.env_variable}}}`}>
                                                        <button
                                                            type='button'
                                                            className='shrink-0 text-brand opacity-70 hover:opacity-100 transition-opacity cursor-pointer'
                                                            title={`Copy {{${variable.env_variable}}}`}
                                                        >
                                                            <Code width={16} height={16} fill='currentColor' />
                                                        </button>
                                                    </CopyOnClick>
                                                </div>

                                                {useSwitch ? (
                                                    <div className='flex items-center justify-between px-3 py-2 bg-[#ffffff06] border border-[#ffffff10] rounded-lg'>
                                                        <span className='text-sm font-medium text-zinc-300'>
                                                            {isStringSwitch
                                                                ? value === 'true'
                                                                    ? 'Enabled'
                                                                    : 'Disabled'
                                                                : value === '1'
                                                                  ? 'On'
                                                                  : 'Off'}
                                                        </span>
                                                        <Switch
                                                            disabled={!editable}
                                                            checked={isStringSwitch ? value === 'true' : value === '1'}
                                                            onCheckedChange={(checked) => {
                                                                if (!editable) return;
                                                                handleVariableChange(
                                                                    variable.env_variable,
                                                                    isStringSwitch
                                                                        ? checked
                                                                            ? 'true'
                                                                            : 'false'
                                                                        : checked
                                                                          ? '1'
                                                                          : '0',
                                                                );
                                                            }}
                                                        />
                                                    </div>
                                                ) : isSelectable ? (
                                                    <div
                                                        data-focus-field
                                                        className='flex items-stretch border border-[#ffffff14] rounded-lg overflow-hidden'
                                                    >
                                                        <span className='flex items-center px-3 font-mono text-xs text-zinc-500 bg-[#ffffff06] border-r border-[#ffffff10] whitespace-nowrap'>
                                                            {`{{${variable.env_variable}}}`}
                                                        </span>
                                                        <DropdownMenu>
                                                            <DropdownMenuTrigger asChild>
                                                                <button
                                                                    className='flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 text-sm bg-transparent hover:bg-[#ffffff06] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors'
                                                                    disabled={!editable}
                                                                >
                                                                    <span className='font-mono text-zinc-100 truncate text-left'>
                                                                        {value || variable.default_value || 'Select…'}
                                                                    </span>
                                                                    <ChevronDown
                                                                        width={14}
                                                                        height={14}
                                                                        fill='currentColor'
                                                                        className='opacity-60 shrink-0'
                                                                    />
                                                                </button>
                                                            </DropdownMenuTrigger>
                                                            <DropdownMenuContent
                                                                className='[width:var(--radix-dropdown-menu-trigger-width)] z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                                                                sideOffset={6}
                                                            >
                                                                <DropdownMenuRadioGroup
                                                                    value={value}
                                                                    onValueChange={(v) =>
                                                                        handleVariableChange(variable.env_variable, v)
                                                                    }
                                                                >
                                                                    {selectValues.map((selectValue) => (
                                                                        <DropdownMenuRadioItem
                                                                            key={selectValue}
                                                                            value={selectValue}
                                                                            className='cursor-pointer'
                                                                        >
                                                                            {selectValue}
                                                                        </DropdownMenuRadioItem>
                                                                    ))}
                                                                </DropdownMenuRadioGroup>
                                                            </DropdownMenuContent>
                                                        </DropdownMenu>
                                                    </div>
                                                ) : (
                                                    <div
                                                        data-focus-field
                                                        className={`flex items-stretch overflow-hidden rounded-lg border transition-colors ${
                                                            error
                                                                ? 'border-red-500/70 bg-red-500/[0.04] [--control-focus:var(--color-red-400)]'
                                                                : 'border-[#ffffff14]'
                                                        }`}
                                                    >
                                                        <span className='flex items-center px-3 font-mono text-xs text-zinc-500 bg-[#ffffff06] border-r border-[#ffffff10] whitespace-nowrap'>
                                                            {`{{${variable.env_variable}}}`}
                                                        </span>
                                                        <input
                                                            type='text'
                                                            aria-invalid={Boolean(error)}
                                                            aria-describedby={
                                                                error
                                                                    ? `software-variable-error-${variable.env_variable}`
                                                                    : undefined
                                                            }
                                                            className='flex-1 min-w-0 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none disabled:opacity-60 disabled:cursor-not-allowed'
                                                            value={value}
                                                            onChange={(e) =>
                                                                handleVariableChange(
                                                                    variable.env_variable,
                                                                    e.target.value,
                                                                )
                                                            }
                                                            placeholder={variable.default_value || 'Enter value…'}
                                                            disabled={!editable}
                                                            readOnly={!editable}
                                                        />
                                                    </div>
                                                )}

                                                {error && (
                                                    <p
                                                        id={`software-variable-error-${variable.env_variable}`}
                                                        className='text-xs text-red-400'
                                                        role='alert'
                                                    >
                                                        {error}
                                                    </p>
                                                )}

                                                {variable.description && (
                                                    <p className='text-xs text-zinc-400 leading-relaxed break-words'>
                                                        {variable.description}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Safety Options */}
                        <div className='space-y-3'>
                            <h3 className='text-base font-semibold tracking-tight text-zinc-100'>Safety Options</h3>
                            <div className='grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2'>
                                <div className='flex items-center justify-between gap-4 bg-[#181818] border border-[#ffffff14] rounded-xl p-4 hover:border-[#ffffff25] transition-colors'>
                                    <div className='flex-1 min-w-0'>
                                        <label className='text-sm font-semibold text-zinc-100 block'>
                                            Create Backup
                                        </label>
                                        <p className='text-xs text-zinc-400 leading-relaxed mt-1'>
                                            {!canCreateBackup
                                                ? 'Backup creation requires permission'
                                                : backupLimit !== 0 &&
                                                    (backupLimit === null || (backups?.backupCount || 0) < backupLimit)
                                                  ? 'Snapshot before applying changes'
                                                  : backupLimit === 0
                                                    ? 'Backups disabled for this server'
                                                    : 'Backup limit reached'}
                                        </p>
                                    </div>
                                    <Switch
                                        checked={canCreateBackup && shouldBackup}
                                        onCheckedChange={setShouldBackup}
                                        disabled={
                                            !canCreateBackup ||
                                            backupLimit === 0 ||
                                            (backupLimit !== null && (backups?.backupCount || 0) >= backupLimit)
                                        }
                                    />
                                </div>

                                <div className='flex items-center justify-between gap-4 bg-[#181818] border border-[#ffffff14] rounded-xl p-4 hover:border-[#ffffff25] transition-colors'>
                                    <div className='flex-1 min-w-0'>
                                        <label className='text-sm font-semibold text-zinc-100 block'>Wipe Files</label>
                                        <p className='text-xs text-zinc-400 leading-relaxed mt-1'>
                                            Delete all files before installing
                                        </p>
                                    </div>
                                    <Switch
                                        checked={canWipeFiles && shouldWipe}
                                        onCheckedChange={setShouldWipe}
                                        disabled={!canWipeFiles}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <div className='flex flex-col sm:flex-row justify-between gap-3 pt-4'>
                    <ActionButton
                        variant='secondary'
                        onClick={() => setCurrentStep('select-software')}
                        className='w-full sm:w-auto'
                    >
                        Back to Software
                    </ActionButton>
                    <ActionButton
                        variant='primary'
                        onClick={proceedToReview}
                        disabled={!eggPreview || isLoading}
                        className='w-full sm:w-auto'
                    >
                        {isLoading && <Spinner size='small' isWhite />}
                        Review Changes
                    </ActionButton>
                </div>
            </WizardSection>
        </div>
    );

    const renderReview = () => (
        <div className='space-y-6'>
            <WizardSection embedded={embedded} title='Review Changes'>
                {selectedEgg && eggPreview && (
                    <div className='space-y-6'>
                        {/* Summary */}
                        <div className='p-4 bg-[#ffffff08] border border-[#ffffff12] rounded-lg'>
                            <h3 className='text-lg font-semibold text-neutral-200 mb-4'>Change Summary</h3>
                            <div className='grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm'>
                                <div>
                                    <span className='text-neutral-400'>From:</span>
                                    <div className='text-neutral-200 font-medium'>
                                        {currentEggName || 'No software'}
                                    </div>
                                </div>
                                <div>
                                    <span className='text-neutral-400'>To:</span>
                                    <div className='text-brand font-medium'>{selectedEgg.attributes.name}</div>
                                </div>
                                <div>
                                    <span className='text-neutral-400'>Category:</span>
                                    <div className='text-neutral-200 font-medium'>{selectedNest?.attributes.name}</div>
                                </div>
                                <div>
                                    <span className='text-neutral-400'>Docker Image:</span>
                                    <div className='text-neutral-200 font-medium'>
                                        {selectedDockerImage || 'Default'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Startup Command Review */}
                        <div className='p-4 bg-[#ffffff08] border border-[#ffffff12] rounded-lg'>
                            <h3 className='text-lg font-semibold text-neutral-200 mb-4'>Startup Configuration</h3>
                            <div className='space-y-3'>
                                <div>
                                    <span className='text-neutral-400 text-sm'>Startup Command:</span>
                                    <div className='mt-1 p-3 bg-[#ffffff08] border border-[#ffffff12] rounded-lg font-mono text-sm text-neutral-200 whitespace-pre-wrap'>
                                        {customStartup || eggPreview.egg.startup}
                                    </div>
                                </div>
                                <div>
                                    <span className='text-neutral-400 text-sm'>Docker Image:</span>
                                    <div className='mt-1 p-3 bg-[#ffffff08] border border-[#ffffff12] rounded-lg text-sm text-neutral-200'>
                                        {selectedDockerImage || 'Default Image'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Configuration Review */}
                        {eggPreview.variables.length > 0 && (
                            <div className='p-4 bg-[#ffffff08] border border-[#ffffff12] rounded-lg'>
                                <h3 className='text-lg font-semibold text-neutral-200 mb-4'>Variable Configuration</h3>
                                <div className='space-y-2'>
                                    {eggPreview.variables.map((variable) => (
                                        <div
                                            key={variable.env_variable}
                                            className='flex justify-between items-center py-2 px-3 bg-[#ffffff08] rounded-lg'
                                        >
                                            <div>
                                                <span className='text-neutral-200 font-medium'>{variable.name}</span>
                                                <span className='text-neutral-500 text-sm ml-2 font-mono'>
                                                    ({variable.env_variable})
                                                </span>
                                            </div>
                                            <div className='text-brand font-mono text-sm'>
                                                {pendingVariables[variable.env_variable] ||
                                                    variable.default_value ||
                                                    'Not set'}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Safety Options Review */}
                        <div className='p-4 bg-[#ffffff08] border border-[#ffffff12] rounded-lg'>
                            <h3 className='text-lg font-semibold text-neutral-200 mb-4'>Safety Options</h3>
                            <div className='space-y-2'>
                                <div className='flex justify-between items-center py-2 px-3 bg-[#ffffff08] rounded-lg'>
                                    <span className='text-neutral-200'>Create Backup</span>
                                    <span className={shouldBackup ? 'text-green-400' : 'text-neutral-400'}>
                                        {shouldBackup ? 'Yes' : 'No'}
                                    </span>
                                </div>
                                <div className='flex justify-between items-center py-2 px-3 bg-[#ffffff08] rounded-lg'>
                                    <span className='text-neutral-200'>Wipe Files</span>
                                    <span className={shouldWipe ? 'text-amber-400' : 'text-neutral-400'}>
                                        {shouldWipe ? 'Yes' : 'No'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* General Warning */}
                        <div className='p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg'>
                            <div className='flex items-start gap-3'>
                                <TriangleExclamation
                                    width={22}
                                    height={22}
                                    fill='currentColor'
                                    className='w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5'
                                />
                                <div>
                                    <h4 className='text-amber-400 font-semibold mb-2'>This will:</h4>
                                    <ul className='text-sm text-neutral-300'>
                                        <li>• Stop and reinstall your server</li>
                                        <li>• Take several minutes to complete</li>
                                        <li>• Modify and remove some files</li>
                                    </ul>
                                    <span className='text-sm font-bold mt-4'>
                                        Please ensure you have backups of important data before proceeding.
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <div className='flex flex-col sm:flex-row justify-between gap-3 pt-4'>
                    <ActionButton
                        variant='secondary'
                        onClick={() => setCurrentStep('configure')}
                        className='w-full sm:w-auto'
                    >
                        Back to Configure
                    </ActionButton>
                    <ActionButton
                        variant='primary'
                        onClick={applyChanges}
                        disabled={isLoading}
                        className='w-full sm:w-auto'
                    >
                        {isLoading && <Spinner size='small' isWhite />}
                        Apply Changes
                    </ActionButton>
                </div>
            </WizardSection>
        </div>
    );

    // Show loading state if server data is not available
    if (!serverData) {
        return (
            <SoftwareWrapper embedded={embedded}>
                {embedded ? (
                    <SoftwareSkeleton />
                ) : (
                    <div className='flex items-center justify-center h-64'>
                        <div className='flex flex-col items-center text-center'>
                            <Spinner size='large' />
                            <p className='text-neutral-400 mt-4'>Loading server information...</p>
                        </div>
                    </div>
                )}
            </SoftwareWrapper>
        );
    }
    function RenderOperationModal() {
        return (
            <OperationProgressModal
                visible={showOperationModal}
                operationId={currentOperationId}
                operationType='Software Change'
                onClose={closeOperationModal}
                onComplete={handleOperationComplete}
                onError={handleOperationError}
            />
        );
    }
    return (
        <SoftwareWrapper embedded={embedded}>
            <div className='space-y-5'>
                {!embedded && (
                    <MainPageHeader direction='column' title='Software Management'>
                        <p className='text-neutral-400 leading-relaxed'>
                            Change your server&apos;s game or software with our guided configuration wizard
                        </p>
                    </MainPageHeader>
                )}

                {/* Progress stepper */}
                {currentStep !== 'overview' && (
                    <div
                        className={
                            embedded
                                ? 'border-b border-[#ffffff0d] px-1 pb-4'
                                : 'rounded-xl border border-[#ffffff12] bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] px-5 py-4'
                        }
                    >
                        <SoftwareStepper
                            steps={[
                                { id: 'select-game', label: 'Category' },
                                { id: 'select-software', label: 'Software' },
                                { id: 'configure', label: 'Configure' },
                                { id: 'review', label: 'Review' },
                            ]}
                            currentStepId={currentStep}
                        />
                    </div>
                )}

                {/* Step Content */}
                {currentStep === 'overview' && renderOverview()}
                {currentStep === 'select-game' && renderGameSelection()}
                {currentStep === 'select-software' && renderSoftwareSelection()}
                {currentStep === 'configure' && renderConfiguration()}
                {currentStep === 'review' && renderReview()}
            </div>

            {/* Wipe Files Confirmation Modal */}
            <ConfirmationModal
                title='Wipe All Files Without Backup?'
                buttonText={wipeCountdown > 0 ? `Yes, Wipe Files (${wipeCountdown}s)` : 'Yes, Wipe Files'}
                visible={showWipeConfirmation}
                onConfirmed={handleWipeConfirm}
                onModalDismissed={() => setShowWipeConfirmation(false)}
                disabled={wipeCountdown > 0 && !shiftPressed}
                loading={wipeLoading}
            >
                <div className='space-y-4'>
                    <div className='flex items-start gap-3 p-4 bg-red-500/10 border border-red-500/20 rounded-lg'>
                        <TriangleExclamation
                            width={22}
                            height={22}
                            fill='currentColor'
                            className='w-5 h-5 text-red-400 flex-shrink-0 mt-0.5'
                        />
                        <div>
                            <h4 className='text-red-400 font-semibold mb-2'>DANGER: No Backup Selected</h4>
                            <p className='text-sm text-neutral-300'>
                                You have chosen to wipe all files <strong>without creating a backup</strong>. This
                                action will <strong>permanently delete ALL files</strong> on your server and cannot be
                                undone.
                            </p>
                        </div>
                    </div>
                    <div className='text-sm text-neutral-300 space-y-2'>
                        <p>
                            <strong>What will happen:</strong>
                        </p>
                        <ul className='list-disc list-inside space-y-1 ml-4'>
                            <li>All server files will be permanently deleted</li>
                            <li>Your server will be stopped and reinstalled</li>
                            <li>Any custom configurations or data will be lost</li>
                            <li>This action cannot be reversed</li>
                        </ul>
                    </div>
                    <p className='text-sm text-neutral-300'>
                        Are you absolutely sure you want to proceed without a backup?
                    </p>
                </div>
            </ConfirmationModal>

            {/* Operation Progress Modal */}
            {RenderOperationModal()}
        </SoftwareWrapper>
    );
};

export default SoftwareContainer;

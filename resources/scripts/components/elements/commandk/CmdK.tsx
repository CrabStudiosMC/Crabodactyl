// Modified by Crabodactyl.
import {
    ArrowUpRightFromSquare,
    ArrowsRotateRight,
    Box,
    BranchesDown,
    CirclePlayFill,
    CircleStopFill,
    ClockArrowRotateLeft,
    CloudArrowUpIn,
    Database,
    FileText,
    FolderOpen,
    Gear,
    House,
    Key,
    Lock,
    Persons,
    Server as ServerIcon,
    Shield,
    Terminal,
} from '@gravity-ui/icons';
import { Command } from 'cmdk';
import { useStoreState } from 'easy-peasy';
import { useEffect, useMemo, useRef, useState } from 'react';
import isEqual from 'react-fast-compare';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import Can from '@/components/elements/Can';
import ModrinthLogo from '@/components/elements/ModrinthLogo';
import Spinner from '@/components/elements/Spinner';
import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

import getServers from '@/api/getServers';
import type { Server } from '@/api/server/getServer';

import { ServerContext } from '@/state/server';

interface Props {
    scope: 'dashboard' | 'server';
}

interface ItemProps {
    close: () => void;
}

interface ServerSearchResultsProps extends ItemProps {
    query: string;
    setSearching: (pending: boolean) => void;
}

const ServerSearchResults = ({ query, close, setSearching }: ServerSearchResultsProps) => {
    const navigate = useNavigate();
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const [servers, setServers] = useState<Server[]>([]);
    const term = query.trim();

    useEffect(() => {
        let cancelled = false;
        setServers([]);
        setSearching(true);
        const timeout = window.setTimeout(
            () => {
                getServers({
                    query: term || undefined,
                    perPage: 8,
                    view: 'summary',
                    type: rootAdmin ? 'admin-all' : undefined,
                })
                    .then((result) => {
                        if (!cancelled) setServers(result.items);
                    })
                    .catch(() => {
                        if (!cancelled) setServers([]);
                    })
                    .finally(() => {
                        if (!cancelled) {
                            setSearching(false);
                        }
                    });
            },
            term ? 180 : 0,
        );

        return () => {
            cancelled = true;
            window.clearTimeout(timeout);
        };
    }, [term, rootAdmin, setSearching]);

    if (!servers.length) return null;

    return (
        <Command.Group heading='Servers'>
            {servers.map((server) => (
                <Command.Item
                    key={server.uuid}
                    value={`${server.name} ${server.id} ${server.uuid} ${server.description ?? ''}`}
                    onSelect={() => {
                        navigate(`/server/${server.id}`);
                        close();
                    }}
                >
                    <ServerIcon fill='currentColor' />
                    <span className='cmdk-server-copy'>
                        <span>{server.name}</span>
                        <small>{server.description || server.id}</small>
                    </span>
                </Command.Item>
            ))}
        </Command.Group>
    );
};

const PanelItems = ({ close }: ItemProps) => {
    const navigate = useNavigate();
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const adminSelectionIsPointer = useRef(false);

    const go = (path: string) => {
        navigate(path);
        close();
    };

    return (
        <Command.Group heading='Panel'>
            <Command.Item keywords={['dashboard', 'servers']} onSelect={() => go('/')}>
                <House fill='currentColor' />
                <span>Servers</span>
            </Command.Item>
            <Command.Item keywords={['profile', 'password', 'two factor']} onSelect={() => go('/account')}>
                <Gear fill='currentColor' />
                <span>Account settings</span>
            </Command.Item>
            <Command.Item keywords={['token', 'credentials']} onSelect={() => go('/account/api')}>
                <Lock fill='currentColor' />
                <span>API credentials</span>
            </Command.Item>
            <Command.Item keywords={['secure shell']} onSelect={() => go('/account/ssh')}>
                <Key fill='currentColor' />
                <span>SSH keys</span>
            </Command.Item>
            {rootAdmin && (
                <Command.Item
                    asChild
                    keywords={['administration', 'management']}
                    onPointerDown={() => {
                        adminSelectionIsPointer.current = true;
                    }}
                    onSelect={() => {
                        if (!adminSelectionIsPointer.current) {
                            const link = document.createElement('a');
                            link.href = '/admin';
                            link.target = '_blank';
                            link.rel = 'noopener noreferrer';
                            document.body.appendChild(link);
                            link.click();
                            link.remove();
                        }
                        adminSelectionIsPointer.current = false;
                        close();
                    }}
                >
                    <a href='/admin' target='_blank' rel='noopener noreferrer'>
                        <Shield fill='currentColor' />
                        <span>Admin panel</span>
                        <ArrowUpRightFromSquare className='cmdk-item-trailing' fill='currentColor' />
                    </a>
                </Command.Item>
            )}
        </Command.Group>
    );
};

const ServerActions = ({ close }: ItemProps) => {
    const status = ServerContext.useStoreState((state) => state.status.value);
    const instance = ServerContext.useStoreState((state) => state.socket.instance);

    const power = (action: 'start' | 'restart' | 'stop') => {
        if (!instance) return;

        toast.success(
            action === 'start'
                ? 'Your server is starting!'
                : action === 'restart'
                  ? 'Your server is restarting.'
                  : 'Your server is being stopped.',
        );
        close();
        instance.send('set state', action);
    };

    return (
        <Command.Group heading='Quick actions'>
            <Can action='control.start'>
                <Command.Item disabled={status !== 'offline'} onSelect={() => power('start')}>
                    <CirclePlayFill fill='currentColor' />
                    <span>Start server</span>
                </Command.Item>
            </Can>
            <Can action='control.restart'>
                <Command.Item disabled={!status} onSelect={() => power('restart')}>
                    <ArrowsRotateRight fill='currentColor' />
                    <span>Restart server</span>
                </Command.Item>
            </Can>
            <Can action='control.stop'>
                <Command.Item disabled={status === 'offline'} onSelect={() => power('stop')}>
                    <CircleStopFill fill='currentColor' />
                    <span>Stop server</span>
                </Command.Item>
            </Can>
        </Command.Group>
    );
};

const ServerItems = ({ close }: ItemProps) => {
    const id = ServerContext.useStoreState((state) => state.server.data?.id);
    const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || [], isEqual);
    const navigate = useNavigate();
    const hasMinecraftLoader = useMemo(() => getAvailableLoaders(eggFeatures).length > 0, [eggFeatures]);

    const go = (path: string) => {
        if (!id) return;
        navigate(`/server/${id}${path}`);
        close();
    };

    return (
        <Command.Group heading='Current server'>
            <Command.Item keywords={['console']} onSelect={() => go('')}>
                <House fill='currentColor' />
                <span>Home</span>
            </Command.Item>
            <Can action='file.*' matchAny>
                <Command.Item onSelect={() => go('/files')}>
                    <FolderOpen fill='currentColor' />
                    <span>Files</span>
                </Command.Item>
            </Can>
            <Can action='database.*' matchAny>
                <Command.Item onSelect={() => go('/databases')}>
                    <Database fill='currentColor' />
                    <span>Databases</span>
                </Command.Item>
            </Can>
            <Can action='backup.*' matchAny>
                <Command.Item onSelect={() => go('/backups')}>
                    <CloudArrowUpIn fill='currentColor' />
                    <span>Backups</span>
                </Command.Item>
            </Can>
            {hasMinecraftLoader && (
                <Can action={['modrinth.download', 'settings.modrinth']} matchAny>
                    <Command.Item keywords={['plugins', 'mods']} onSelect={() => go('/mods')}>
                        <ModrinthLogo />
                        <span>Plugins &amp; Mods</span>
                    </Command.Item>
                </Can>
            )}
            <Can action='allocation.*' matchAny>
                <Command.Item keywords={['ports', 'allocations']} onSelect={() => go('/network')}>
                    <BranchesDown fill='currentColor' />
                    <span>Networking</span>
                </Command.Item>
            </Can>
            <Can action={['startup.read', 'startup.update', 'startup.docker-image']} matchAny>
                <Command.Item onSelect={() => go('/settings')}>
                    <Terminal fill='currentColor' />
                    <span>Startup</span>
                </Command.Item>
            </Can>
            <Can action='startup.software'>
                <Command.Item onSelect={() => go('/settings')}>
                    <Box fill='currentColor' />
                    <span>Software</span>
                </Command.Item>
            </Can>
            <Can action='schedule.*' matchAny>
                <Command.Item onSelect={() => go('/schedules')}>
                    <ClockArrowRotateLeft fill='currentColor' />
                    <span>Schedules</span>
                </Command.Item>
            </Can>
            <Can
                action={[
                    'settings.*',
                    'file.sftp',
                    'startup.read',
                    'startup.update',
                    'startup.docker-image',
                    'startup.software',
                ]}
                matchAny
            >
                <Command.Item onSelect={() => go('/settings')}>
                    <Gear fill='currentColor' />
                    <span>Settings</span>
                </Command.Item>
            </Can>
            <Can action='user.*' matchAny>
                <Command.Item onSelect={() => go('/users')}>
                    <Persons fill='currentColor' />
                    <span>Users</span>
                </Command.Item>
            </Can>
            <Can action='activity.*' matchAny>
                <Command.Item keywords={['audit', 'history']} onSelect={() => go('/activity')}>
                    <FileText fill='currentColor' />
                    <span>Audit log</span>
                </Command.Item>
            </Can>
        </Command.Group>
    );
};

const CommandMenu = ({ scope }: Props) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('All');
    const [selected, setSelected] = useState('');
    const [searching, setSearching] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const filters = scope === 'server' ? ['All', 'Actions', 'Pages', 'Servers'] : ['All', 'Pages', 'Servers'];
    const showPages = filter === 'All' || filter === 'Pages';
    const showServers = filter === 'Servers' || (filter === 'All' && (scope === 'dashboard' || !!query.trim()));

    const changeOpen = (next: boolean) => {
        setOpen(next);
        if (!next) {
            setQuery('');
            setFilter('All');
            setSelected('');
        }
    };

    useEffect(() => {
        const down = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                changeOpen(!open);
            }
        };

        document.addEventListener('keydown', down);
        return () => document.removeEventListener('keydown', down);
    }, [open]);

    return (
        <Command.Dialog
            open={open}
            onOpenChange={changeOpen}
            label='Command menu'
            value={selected}
            onValueChange={setSelected}
        >
            <Command.Input
                ref={input}
                value={query}
                onValueChange={setQuery}
                placeholder='Search Crabodactyl'
                autoFocus
            />

            <Command.List key={filter}>
                <Command.Empty>
                    {showServers && searching ? (
                        <>
                            <Spinner size='small' />
                            <span>Searching servers…</span>
                        </>
                    ) : (
                        'No matching results.'
                    )}
                </Command.Empty>
                {scope === 'server' && (filter === 'All' || filter === 'Actions') && (
                    <ServerActions close={() => changeOpen(false)} />
                )}
                {scope === 'server' && showPages && <ServerItems close={() => changeOpen(false)} />}
                {showServers && (
                    <ServerSearchResults query={query} close={() => changeOpen(false)} setSearching={setSearching} />
                )}
                {showPages && <PanelItems close={() => changeOpen(false)} />}
            </Command.List>

            <div className='cmdk-footer' role='group' aria-label='Filter results'>
                {filters.map((name) => (
                    <button
                        key={name}
                        type='button'
                        aria-pressed={filter === name}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') event.stopPropagation();
                        }}
                        onClick={() => {
                            if (name !== filter) setSelected('');
                            setFilter(name);
                            input.current?.focus();
                        }}
                    >
                        {name}
                    </button>
                ))}
            </div>
        </Command.Dialog>
    );
};

export default CommandMenu;

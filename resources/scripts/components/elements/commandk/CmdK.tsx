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
    Magnifier,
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
    completedTerm: string;
    setCompletedTerm: (term: string) => void;
}

const ServerSearchResults = ({ query, close, completedTerm, setCompletedTerm }: ServerSearchResultsProps) => {
    const navigate = useNavigate();
    const rootAdmin = useStoreState((state) => state.user.data!.rootAdmin);
    const [servers, setServers] = useState<Server[]>([]);
    const [loading, setLoading] = useState(false);
    const term = query.trim();
    const isSearching = loading || completedTerm !== term;

    useEffect(() => {
        if (!term) {
            setServers([]);
            setLoading(false);
            setCompletedTerm('');
            return;
        }

        let cancelled = false;
        setServers([]);
        setLoading(true);
        const timeout = window.setTimeout(() => {
            getServers({ query: term, perPage: 8, view: 'summary', type: rootAdmin ? 'admin-all' : undefined })
                .then((result) => {
                    if (!cancelled) setServers(result.items);
                })
                .catch(() => {
                    if (!cancelled) setServers([]);
                })
                .finally(() => {
                    if (!cancelled) {
                        setCompletedTerm(term);
                        setLoading(false);
                    }
                });
        }, 180);

        return () => {
            cancelled = true;
            window.clearTimeout(timeout);
        };
    }, [term, rootAdmin, setCompletedTerm]);

    if (!term) return null;
    if (!isSearching && servers.length === 0) return null;

    return (
        <Command.Group heading='Servers'>
            {isSearching ? (
                <Command.Item disabled forceMount value={`${term} searching servers`}>
                    <Spinner size='small' />
                    <span>Searching servers…</span>
                </Command.Item>
            ) : servers.length > 0 ? (
                servers.map((server) => (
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
                ))
            ) : null}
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
            <Command.Item keywords={['account', 'audit', 'history']} onSelect={() => go('/account/activity')}>
                <FileText fill='currentColor' />
                <span>Account activity</span>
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

const ServerItems = ({ close }: ItemProps) => {
    const id = ServerContext.useStoreState((state) => state.server.data?.id);
    const status = ServerContext.useStoreState((state) => state.status.value);
    const instance = ServerContext.useStoreState((state) => state.socket.instance);
    const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || [], isEqual);
    const navigate = useNavigate();
    const hasMinecraftLoader = useMemo(() => getAvailableLoaders(eggFeatures).length > 0, [eggFeatures]);

    const go = (path: string) => {
        if (!id) return;
        navigate(`/server/${id}${path}`);
        close();
    };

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
        <>
            <Command.Group heading='Power controls'>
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

            <Command.Separator />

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
        </>
    );
};

const CommandMenu = ({ scope }: Props) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [completedServerSearchTerm, setCompletedServerSearchTerm] = useState('');
    const term = query.trim();
    const serverSearchPending = !!term && completedServerSearchTerm !== term;

    const changeOpen = (next: boolean) => {
        setOpen(next);
        if (!next) setQuery('');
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
        <Command.Dialog open={open} onOpenChange={changeOpen} label='Command menu'>
            <div className='cmdk-search'>
                <Magnifier aria-hidden fill='currentColor' />
                <Command.Input
                    value={query}
                    onValueChange={setQuery}
                    placeholder='Search pages, commands and servers…'
                    autoFocus
                />
                <kbd>ESC</kbd>
            </div>

            <Command.List>
                <Command.Empty>
                    {serverSearchPending ? (
                        <>
                            <Spinner size='small' />
                            <span>Searching servers…</span>
                        </>
                    ) : (
                        'No matching commands.'
                    )}
                </Command.Empty>
                {scope === 'server' && <ServerItems close={() => changeOpen(false)} />}
                {scope === 'server' && <Command.Separator />}
                <ServerSearchResults
                    query={query}
                    close={() => changeOpen(false)}
                    completedTerm={completedServerSearchTerm}
                    setCompletedTerm={setCompletedServerSearchTerm}
                />
                {term && <Command.Separator />}
                <PanelItems close={() => changeOpen(false)} />
            </Command.List>

            <div className='cmdk-footer' aria-hidden>
                <span>
                    <kbd>↑</kbd>
                    <kbd>↓</kbd> Navigate
                </span>
                <span>
                    <kbd>↵</kbd> Select
                </span>
                <span>
                    <kbd>ESC</kbd> Close
                </span>
            </div>
        </Command.Dialog>
    );
};

export default CommandMenu;

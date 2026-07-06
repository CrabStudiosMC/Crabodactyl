// Modified by Crabodactyl.
import {
    ArrowsRotateRight,
    Box,
    BranchesDown,
    CirclePlayFill,
    CircleStopFill,
    ClockArrowRotateLeft,
    CloudArrowUpIn,
    Database,
    FolderOpen,
    Gear,
    House,
    FileText,
    Persons,
    Terminal,
} from '@gravity-ui/icons';
import { Command } from 'cmdk';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import isEqual from 'react-fast-compare';
import { toast } from 'sonner';

import Can from '@/components/elements/Can';
import { getAvailableLoaders } from '@/components/server/modrinth/eggfeatures';

import { ServerContext } from '@/state/server';

import ModrinthLogo from '../ModrinthLogo';

const CommandMenu = () => {
    const [open, setOpen] = useState(false);
    const id = ServerContext.useStoreState((state) => state.server.data?.id);
    const navigate = useNavigate();
    const status = ServerContext.useStoreState((state) => state.status.value);
    const instance = ServerContext.useStoreState((state) => state.socket.instance);
    const eggFeatures = ServerContext.useStoreState((state) => state.server.data?.eggFeatures || [], isEqual);

    // Mirrors the sidebar's requiresMinecraft visibility rule for the
    // Plugins & Mods entry — hide it on servers that aren't running a
    // Minecraft loader.
    const hasMinecraftLoader = useMemo(() => getAvailableLoaders(eggFeatures).length > 0, [eggFeatures]);

    const cmdkPowerAction = (action: string) => {
        if (instance) {
            if (action === 'start') {
                toast.success('Your server is starting!');
            } else if (action === 'restart') {
                toast.success('Your server is restarting.');
            } else {
                toast.success('Your server is being stopped.');
            }
            setOpen(false);
            instance.send('set state', action === 'kill-confirmed' ? 'kill' : action);
        }
    };

    const cmdkNavigate = (url: string) => {
        navigate('/server/' + id + url);
        setOpen(false);
    };

    useEffect(() => {
        const down = (e) => {
            if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((open) => !open);
            }
        };

        document.addEventListener('keydown', down);
        return () => document.removeEventListener('keydown', down);
    }, []);

    // Click-outside-to-close. cmdk's Dialog wraps Radix Dialog which should
    // dismiss on overlay click, but the current setup doesn't fire, so close
    // manually when a click lands outside the [cmdk-root] content.
    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            const root = document.querySelector('[cmdk-root]');
            if (root && !root.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        const t = setTimeout(() => document.addEventListener('mousedown', handler), 0);
        return () => {
            clearTimeout(t);
            document.removeEventListener('mousedown', handler);
        };
    }, [open]);

    return (
        <Command.Dialog open={open} onOpenChange={setOpen} label='Global Command Menu'>
            <Command.Input placeholder='Type a command or search…' autoFocus />
            <Command.List>
                <Command.Empty>No results found.</Command.Empty>

                <Command.Group heading='Power controls'>
                    <Can action={'control.start'}>
                        <Command.Item disabled={status !== 'offline'} onSelect={() => cmdkPowerAction('start')}>
                            <CirclePlayFill fill='currentColor' />
                            Start server
                        </Command.Item>
                    </Can>
                    <Can action={'control.restart'}>
                        <Command.Item disabled={!status} onSelect={() => cmdkPowerAction('restart')}>
                            <ArrowsRotateRight fill='currentColor' />
                            Restart server
                        </Command.Item>
                    </Can>
                    <Can action={'control.stop'}>
                        <Command.Item disabled={status === 'offline'} onSelect={() => cmdkPowerAction('stop')}>
                            <CircleStopFill fill='currentColor' />
                            Stop server
                        </Command.Item>
                    </Can>
                </Command.Group>

                <Command.Group heading='Navigate'>
                    <Command.Item onSelect={() => cmdkNavigate('')}>
                        <House fill='currentColor' />
                        Home
                    </Command.Item>
                    <Can action={'file.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/files')}>
                            <FolderOpen fill='currentColor' />
                            Files
                        </Command.Item>
                    </Can>
                    <Can action={'database.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/databases')}>
                            <Database fill='currentColor' />
                            Databases
                        </Command.Item>
                    </Can>
                    <Can action={'backup.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/backups')}>
                            <CloudArrowUpIn fill='currentColor' />
                            Backups
                        </Command.Item>
                    </Can>
                    {hasMinecraftLoader && (
                        <Can action={['modrinth.download', 'settings.modrinth']} matchAny>
                            <Command.Item onSelect={() => cmdkNavigate('/mods')}>
                                <ModrinthLogo />
                                Plugins &amp; Mods
                            </Command.Item>
                        </Can>
                    )}
                    <Can action={'allocation.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/network')}>
                            <BranchesDown fill='currentColor' />
                            Networking
                        </Command.Item>
                    </Can>
                    {/* Startup and Software now live on the Settings page; kept as
                        palette aliases so searching for them still works. */}
                    <Can action={['startup.read', 'startup.update', 'startup.docker-image']} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/settings')}>
                            <Terminal fill='currentColor' />
                            Startup
                        </Command.Item>
                    </Can>
                    <Can action={'startup.software'}>
                        <Command.Item onSelect={() => cmdkNavigate('/settings')}>
                            <Box fill='currentColor' />
                            Software
                        </Command.Item>
                    </Can>
                    <Can action={'schedule.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/schedules')}>
                            <ClockArrowRotateLeft fill='currentColor' />
                            Schedules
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
                        <Command.Item onSelect={() => cmdkNavigate('/settings')}>
                            <Gear fill='currentColor' />
                            Settings
                        </Command.Item>
                    </Can>
                    <Can action={'user.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/users')}>
                            <Persons fill='currentColor' />
                            Users
                        </Command.Item>
                    </Can>
                    <Can action={'activity.*'} matchAny>
                        <Command.Item onSelect={() => cmdkNavigate('/activity')}>
                            <FileText fill='currentColor' />
                            Audit Log
                        </Command.Item>
                    </Can>
                </Command.Group>
            </Command.List>
        </Command.Dialog>
    );
};

export default CommandMenu;

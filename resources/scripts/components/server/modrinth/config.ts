// Modified by Crabodactyl.
import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import React, { ReactNode, createContext, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';

import type { ModrinthVersion } from './useInstallMod';

// ==================== TYPES ====================
export type ModLoader = {
    id: string;
    name: string;
    icon?: string;
    supportedEnvironments: ('client' | 'server')[];
    supportedProjectTypes: string[];
};

export type GameVersion = {
    id: string;
    name: string;
    type: 'release' | 'snapshot' | 'beta';
    releaseDate?: string;
    isFeatured?: boolean;
};

export interface Mod {
    id: string;
    project_id: string;
    project_type: string;
    slug: string;
    author: string;
    title: string;
    description: string;
    categories: string[];
    display_categories: string[];
    versions: string[];
    downloads: number;
    follows: number;
    icon_url: string;
    date_created: string;
    date_modified: string;
    latest_version: string;
    license: string;
    client_side: string;
    server_side: string;
    gallery: string[];
    featured_gallery: string | null;
    color: number;
}

export type ModDetail = Mod & {
    team: string;
    dependencies: string[];
};

interface ApiResponse<T> {
    data: T;
    status: number;
    timestamp: number;
}

// ==================== CONFIG ====================
const fetchVersion = async () => {
    try {
        const response = await axios.get('/api/client/version');
        return response.data;
    } catch (error: any) {
        console.error('Error fetching app version:', error.response?.data || error.message);
        toast.error('Failed to fetch app version. Using default.');
        return { version: 'unknown' };
    }
};

const data = await fetchVersion();
export const appVersion = data.version;

export const MODRINTH_CONFIG = {
    apiBaseUrl: 'https://api.modrinth.com/v2',
    frontendUrl: 'https://modrinth.com',
    // Note: User-Agent is intentionally omitted. Browsers reject any
    // attempt to set it from JS (it's a forbidden header name), so trying
    // would just produce a console warning on every request. The browser
    // sends its own UA automatically. If we ever need to identify the
    // panel to Modrinth, the request must be proxied via the backend.
    // appVersion is kept in the signature so callers don't have to change.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    getHeaders(appVersion: string): Record<string, string> {
        return {
            'Content-Type': 'application/json',
            Accept: 'application/json',
        };
    },
    defaultTimeout: 15000,
    maxRetries: 3,
};

// ==================== CONTEXT & HOOK ====================
interface GlobalState {
    mods: Mod[];
    loaders: ModLoader[];
    gameVersions: GameVersion[];
    selectedLoaders: string[];
    selectedVersions: string[];
    searchQuery: string;
    lastUpdated: number;
}

interface GlobalStateContextType extends GlobalState {
    setMods: (mods: Mod[]) => void;
    setLoaders: (loaders: ModLoader[]) => void;
    setGameVersions: (versions: GameVersion[]) => void;
    setSelectedLoaders: (loaders: string[]) => void;
    setSelectedVersions: (versions: string[]) => void;
    setSearchQuery: (query: string) => void;
    updateGameVersions: (versions: GameVersion[]) => void;
    updateLoaders: (loaders: ModLoader[]) => void;
}

export const GlobalStateContext = createContext<GlobalStateContextType | null>(null);

export const useGlobalStateContext = () => {
    const context = useContext(GlobalStateContext);
    if (!context) {
        throw new Error('useGlobalStateContext must be used within a GlobalStateProvider');
    }
    return context;
};

interface GlobalStateProviderProps {
    children: ReactNode;
}

export const GlobalStateProvider: React.FC<GlobalStateProviderProps> = ({ children }) => {
    const [mods, setMods] = useState<Mod[]>([]);
    const [loaders, setLoaders] = useState<ModLoader[]>([]);
    const [gameVersions, setGameVersions] = useState<GameVersion[]>([]);
    const [selectedLoaders, setSelectedLoaders] = useState<string[]>([]);
    const [selectedVersions, setSelectedVersions] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [lastUpdated, setLastUpdated] = useState(0);

    const updateGameVersions = (versions: GameVersion[]) => {
        setGameVersions(versions);
        setLastUpdated(Date.now());
    };

    const updateLoaders = (loaders: ModLoader[]) => {
        setLoaders(loaders);
        setLastUpdated(Date.now());
    };

    const value: GlobalStateContextType = {
        mods,
        loaders,
        gameVersions,
        selectedLoaders,
        selectedVersions,
        searchQuery,
        lastUpdated,
        setMods,
        setLoaders,
        setGameVersions,
        setSelectedLoaders,
        setSelectedVersions,
        setSearchQuery,
        updateGameVersions,
        updateLoaders,
    };

    return React.createElement(GlobalStateContext.Provider, { value }, children);
};

// ==================== API SERVICE ====================
export const ModrinthService = {
    api: axios.create({
        baseURL: MODRINTH_CONFIG.apiBaseUrl,
        timeout: MODRINTH_CONFIG.defaultTimeout,
    }),

    async init(appVersion: string): Promise<boolean> {
        try {
            this.api.interceptors.request.use((config) => {
                config.headers = {
                    ...config.headers,
                    ...MODRINTH_CONFIG.getHeaders(appVersion),
                };
                return config;
            });

            this.api.interceptors.response.use(undefined, async (error: AxiosError) => {
                const config = error.config as AxiosRequestConfig & { _retryCount?: number };
                config._retryCount = config._retryCount || 0;

                if (error.response?.status === 429 || error.response?.status >= 500) {
                    if (config._retryCount < MODRINTH_CONFIG.maxRetries) {
                        config._retryCount++;
                        const delay = Math.pow(2, config._retryCount) * 1000;
                        await new Promise((resolve) => setTimeout(resolve, delay));
                        return this.api(config);
                    }
                }
                return Promise.reject(error);
            });

            return true;
        } catch (error) {
            console.error('ModrinthService initialization failed:', error);
            return false;
        }
    },

    async fetchLoaders(): Promise<ApiResponse<ModLoader[]>> {
        try {
            const response = await this.api.get('/tag/loader');
            const loaders = response.data.map((loader: any) => ({
                id: loader.name.toLowerCase(),
                name: loader.name,
                icon: loader.icon,
                supportedEnvironments: loader.supported_project_types.includes('mod')
                    ? ['client', 'server']
                    : ['server'],
                supportedProjectTypes: loader.supported_project_types,
            }));

            return {
                data: loaders,
                status: response.status,
                timestamp: Date.now(),
            };
        } catch (error) {
            console.error('Loader fetch error:', error);
            throw new EnhancedError('Failed to fetch loaders', error);
        }
    },

    async fetchGameVersions(): Promise<ApiResponse<GameVersion[]>> {
        try {
            const response = await this.api.get('/tag/game_version');
            const versions = response.data.map((version: any) => ({
                id: version.version,
                name: version.version,
                type: version.version_type,
                releaseDate: version.date_released,
                isFeatured: version.featured,
            }));

            return {
                data: versions,
                status: response.status,
                timestamp: Date.now(),
            };
        } catch (error) {
            console.error('Version fetch error:', error);
            throw new EnhancedError('Failed to fetch game versions', error);
        }
    },

    async searchMods(params: {
        query?: string;
        facets?: string[][];
        limit?: number;
        offset?: number;
        index?: 'relevance' | 'downloads' | 'updated' | 'newest';
    }): Promise<ApiResponse<Mod[]>> {
        try {
            // Build the query parameters properly
            const processedParams: Record<string, any> = {
                limit: params.limit?.toString() || '20',
            };

            // Add query if provided
            if (params.query) {
                processedParams.query = params.query;
            }

            // Add facets if provided - convert to JSON string if array of arrays
            if (params.facets && params.facets.length > 0) {
                // Modrinth API expects facets as a JSON string
                processedParams.facets = JSON.stringify(params.facets);
            }
            console.log(processedParams);

            // Add offset if provided
            if (params.offset) {
                processedParams.offset = params.offset.toString();
            }

            // Add index if provided
            if (params.index) {
                processedParams.index = params.index;
            }

            //console.log('Modrinth API Request:', {
            //    url: '/search',
            //    params: processedParams,
            //    fullParams: params,
            //});

            const response = await this.api.get('/search', { params: processedParams });

            // console.log('Modrinth API Response:', {
            //     status: response.status,
            //     hits: response.data.hits?.length || 0,
            //     total_hits: response.data.total_hits,
            //     firstHit: response.data.hits?.[0],
            // });

            const mods = response.data.hits.map((mod: any) => ({
                id: mod.project_id,
                project_id: mod.project_id,
                project_type: mod.project_type,
                slug: mod.slug,
                author: mod.author,
                title: mod.title,
                description: mod.description,
                categories: mod.categories,
                display_categories: mod.display_categories,
                versions: mod.versions,
                downloads: mod.downloads,
                follows: mod.follows,
                icon_url: mod.icon_url,
                date_created: mod.date_created,
                date_modified: mod.date_modified,
                latest_version: mod.latest_version,
                license: mod.license,
                client_side: mod.client_side,
                server_side: mod.server_side,
                gallery: mod.gallery,
                featured_gallery: mod.featured_gallery,
                color: mod.color,
            }));

            // console.log('Processed mods:', mods.length, 'first mod:', mods[0]);

            return {
                data: mods,
                status: response.status,
                timestamp: Date.now(),
            };
        } catch (error) {
            console.error('Mod search error:', error);
            if (error instanceof AxiosError) {
                console.error('API Error Details:', {
                    status: error.response?.status,
                    data: error.response?.data,
                    config: error.config,
                });
            }
            throw new EnhancedError('Failed to search mods', error);
        }
    },

    /**
     * Fetches all versions of a Modrinth project, optionally filtered by
     * loaders and game versions. Modrinth returns the list sorted by
     * date_published descending, so [0] is the newest match.
     */
    async fetchProjectVersions(
        projectId: string,
        opts?: { loaders?: string[]; gameVersions?: string[] },
    ): Promise<any[]> {
        const params: Record<string, string> = {};
        if (opts?.loaders && opts.loaders.length > 0) {
            params.loaders = JSON.stringify(opts.loaders);
        }
        if (opts?.gameVersions && opts.gameVersions.length > 0) {
            params.game_versions = JSON.stringify(opts.gameVersions);
        }
        const response = await this.api.get(`/project/${projectId}/version`, { params });
        return response.data;
    },

    /**
     * Resolves a set of file SHA-1 hashes to their Modrinth versions via
     * POST /version_files. Returns a map keyed by hash; only matched hashes are
     * present in the response (unknown jars are simply absent). Batched so a
     * single refresh costs one request (chunked at 500 to stay well under
     * Modrinth's limits, though a server realistically never has that many).
     */
    async getVersionsFromHashes(hashes: string[]): Promise<Record<string, ModrinthVersion>> {
        const result: Record<string, ModrinthVersion> = {};
        for (let i = 0; i < hashes.length; i += 500) {
            const chunk = hashes.slice(i, i + 500);
            if (chunk.length === 0) continue;
            const response = await this.api.post('/version_files', {
                hashes: chunk,
                algorithm: 'sha1',
            });
            Object.assign(result, response.data as Record<string, ModrinthVersion>);
        }
        return result;
    },

    /**
     * Checks for newer versions of the given file hashes via
     * POST /version_files/update, constrained to the supplied loaders and game
     * versions. Returns a map keyed by the ORIGINAL hash -> the latest matching
     * version (which may be the same version if already up to date).
     */
    async checkUpdates(
        hashes: string[],
        loaders: string[],
        gameVersions: string[],
    ): Promise<Record<string, ModrinthVersion>> {
        const result: Record<string, ModrinthVersion> = {};
        for (let i = 0; i < hashes.length; i += 500) {
            const chunk = hashes.slice(i, i + 500);
            if (chunk.length === 0) continue;
            const response = await this.api.post('/version_files/update', {
                hashes: chunk,
                algorithm: 'sha1',
                loaders,
                game_versions: gameVersions,
            });
            Object.assign(result, response.data as Record<string, ModrinthVersion>);
        }
        return result;
    },

    /**
     * Bulk-resolves Modrinth projects by id via GET /projects?ids=[...]. The
     * version-file lookups return version objects, which carry neither the
     * project's display name nor its icon — those live on the project. Returns
     * a map keyed by project id. Chunked at 250 ids/request.
     */
    async getProjects(ids: string[]): Promise<Record<string, { title: string; icon_url: string | null }>> {
        const result: Record<string, { title: string; icon_url: string | null }> = {};
        const unique = Array.from(new Set(ids)).filter((id) => id.length > 0);
        for (let i = 0; i < unique.length; i += 250) {
            const chunk = unique.slice(i, i + 250);
            if (chunk.length === 0) continue;
            const response = await this.api.get('/projects', {
                params: { ids: JSON.stringify(chunk) },
            });
            for (const project of response.data as Array<{ id: string; title: string; icon_url: string | null }>) {
                result[project.id] = { title: project.title, icon_url: project.icon_url ?? null };
            }
        }
        return result;
    },

    async getModDetails(modId: string): Promise<ApiResponse<ModDetail>> {
        try {
            const [project, versions] = await Promise.all([
                this.api.get(`/project/${modId}`),
                this.api.get(`/project/${modId}/version`),
            ]);

            return {
                data: {
                    ...project.data,
                    versions: versions.data,
                    team: project.data.team,
                    gallery: project.data.gallery,
                    dependencies: project.data.dependencies,
                },
                status: project.status,
                timestamp: Date.now(),
            };
        } catch (error) {
            console.error('Mod details error:', error);
            throw new EnhancedError('Failed to get mod details', error);
        }
    },
};

// ==================== UTILITIES ====================
class EnhancedError extends Error {
    originalError?: Error;

    constructor(message: string, originalError?: unknown) {
        super(message);
        this.name = 'ModrinthServiceError';
        if (originalError instanceof Error) {
            this.originalError = originalError;
            this.stack = originalError.stack;
        }
    }
}

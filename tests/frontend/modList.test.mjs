import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import ts from 'typescript';

const componentPath = new URL('../../resources/scripts/components/server/modrinth/ModList.tsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
    fileName: 'ModList.tsx',
    compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: false,
    },
});

const elements = (node) => {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!node || typeof node !== 'object') return [];
    return [node, ...elements(node.props?.children)];
};

const cardIdentities = (node, path = 'root') => {
    if (Array.isArray(node)) return node.flatMap((child, index) => cardIdentities(child, `${path}/${index}`));
    if (!node || typeof node !== 'object') return [];
    if (node.type === 'ModCard') {
        return [{ id: node.props.mod.id, parent: path.slice(0, path.lastIndexOf('/')), key: node.key }];
    }
    return cardIdentities(node.props?.children, `${path}/children`);
};

// Execute the actual component, including effect cleanups, against deferred
// transports so that responses can finish in either order without real requests.
const mount = () => {
    const requests = [];
    const errors = [];
    const hooks = [];
    let cursor = 0;
    let dirty = true;
    let effects = [];
    let tree;
    const context = {
        mods: [],
        selectedLoaders: ['paper'],
        selectedVersions: ['1.21'],
        searchQuery: 'first',
        setMods(mods) {
            context.mods = mods;
            dirty = true;
        },
    };
    const react = {
        useState(initial) {
            const slot = cursor++;
            if (!hooks[slot]) {
                hooks[slot] = { value: initial };
                hooks[slot].set = (next) => {
                    const value = typeof next === 'function' ? next(hooks[slot].value) : next;
                    if (!Object.is(value, hooks[slot].value)) {
                        hooks[slot].value = value;
                        dirty = true;
                    }
                };
            }
            return [hooks[slot].value, hooks[slot].set];
        },
        useEffect(effect, deps) {
            const slot = cursor++;
            const previous = hooks[slot];
            if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) {
                hooks[slot] = { deps, cleanup: previous?.cleanup };
                effects.push(() => {
                    hooks[slot].cleanup?.();
                    hooks[slot].cleanup = effect();
                });
            }
        },
    };
    const jsx = (type, props, key) => ({ type, props, key });
    const modules = {
        react,
        'react/jsx-runtime': { jsx, jsxs: jsx },
        '@gravity-ui/icons': { Box: 'Box' },
        sonner: { toast: { error: (message) => errors.push(message) } },
        '@/components/elements/Spinner': { default: 'Spinner' },
        './ModCard': { ModCard: 'ModCard' },
        './config': {
            useGlobalStateContext: () => context,
            ModrinthService: {
                searchMods(params) {
                    let resolve;
                    let reject;
                    const promise = new Promise((yes, no) => {
                        resolve = yes;
                        reject = no;
                    });
                    requests.push({ params, resolve, reject });
                    return promise;
                },
            },
        },
    };
    const Component = new Function('require', 'exports', `${outputText}\nreturn exports.ModList;`)((name) => {
        if (!modules[name]) throw new Error(`Unsupported test dependency: ${name}`);
        return modules[name];
    }, {});
    const render = () => {
        for (let pass = 0; dirty; pass++) {
            if (pass > 20) throw new Error('Mod list effects did not settle');
            dirty = false;
            cursor = 0;
            effects = [];
            tree = Component();
            effects.forEach((effect) => effect());
        }
    };
    render();

    return {
        requests,
        errors,
        search(query) {
            context.searchQuery = query;
            dirty = true;
            render();
        },
        async settle() {
            await new Promise((done) => setImmediate(done));
            render();
        },
        get loading() {
            return elements(tree).some((node) => node.type === 'Spinner');
        },
        get cards() {
            return elements(tree)
                .filter((node) => node.type === 'ModCard')
                .map((node) => node.props.mod.id);
        },
        get cardIdentities() {
            return cardIdentities(tree);
        },
        get resultsInert() {
            return elements(tree).some((node) => node.props?.inert === true);
        },
    };
};

describe('Modrinth search request ordering', () => {
    test('starts the latest query while the previous query is pending and ignores its later success', async () => {
        const app = mount();
        app.search('latest');

        expect(app.requests.map(({ params }) => params.query)).toEqual(['first', 'latest']);
        expect(app.loading).toBe(true);
        app.requests[1].resolve({ data: [{ id: 'latest-result' }] });
        await app.settle();
        expect(app.cards).toEqual(['latest-result']);
        expect(app.loading).toBe(false);

        app.requests[0].resolve({ data: [{ id: 'outdated-result' }] });
        await app.settle();
        expect(app.cards).toEqual(['latest-result']);
        expect(app.errors).toEqual([]);
    });

    test('an old completion does not end the latest request loading state', async () => {
        const app = mount();
        app.search('latest');
        app.requests[0].resolve({ data: [{ id: 'outdated-result' }] });
        await app.settle();

        expect(app.loading).toBe(true);
        expect(app.cards).toEqual([]);
        app.requests[1].resolve({ data: [{ id: 'latest-result' }] });
        await app.settle();
        expect(app.loading).toBe(false);
        expect(app.cards).toEqual(['latest-result']);
    });

    test('a superseded rejection does not display an error or clear the latest loading state', async () => {
        const app = mount();
        app.search('latest');
        app.requests[0].reject(new Error('Outdated search failed'));
        await app.settle();

        expect(app.errors).toEqual([]);
        expect(app.loading).toBe(true);
        app.requests[1].resolve({ data: [{ id: 'latest-result' }] });
        await app.settle();
        expect(app.cards).toEqual(['latest-result']);
        expect(app.loading).toBe(false);
    });

    test('a current failure ends loading and a subsequent search can recover', async () => {
        const app = mount();
        app.requests[0].reject(new Error('Search unavailable'));
        await app.settle();

        expect(app.loading).toBe(false);
        expect(app.errors).toEqual(['Search unavailable']);
        app.search('retry');
        expect(app.loading).toBe(true);
        app.requests[1].resolve({ data: [{ id: 'recovered-result' }] });
        await app.settle();
        expect(app.cards).toEqual(['recovered-result']);
        expect(app.loading).toBe(false);
    });

    test('preserves card identity through refresh and changed version metadata', async () => {
        const app = mount();
        app.requests[0].resolve({ data: [{ id: 'installing-project', latest_version: 'v1' }] });
        await app.settle();
        const identity = app.cardIdentities;

        app.search('updated query');
        expect(app.loading).toBe(true);
        expect(app.cards).toEqual(['installing-project']);
        expect(app.resultsInert).toBe(true);
        // React retains the card's installation guard and confirmation resolver
        // only while its parent position and project key remain unchanged.
        expect(app.cardIdentities).toEqual(identity);

        app.requests[1].resolve({ data: [{ id: 'installing-project', latest_version: 'v2' }] });
        await app.settle();
        expect(app.cardIdentities).toEqual(identity);
        expect(app.resultsInert).toBe(false);
        expect(app.loading).toBe(false);
    });

    test('a failed refresh preserves mounted cards and blocks stale-result actions until recovery', async () => {
        const app = mount();
        app.requests[0].resolve({ data: [{ id: 'confirming-project' }] });
        await app.settle();
        const identity = app.cardIdentities;

        app.search('unavailable query');
        app.requests[1].reject(new Error('Search unavailable'));
        await app.settle();
        expect(app.cards).toEqual(['confirming-project']);
        expect(app.cardIdentities).toEqual(identity);
        expect(app.resultsInert).toBe(true);
        expect(app.errors).toEqual(['Search unavailable']);

        app.search('retry');
        app.requests[2].resolve({ data: [{ id: 'confirming-project' }] });
        await app.settle();
        expect(app.cardIdentities).toEqual(identity);
        expect(app.resultsInert).toBe(false);
    });
});

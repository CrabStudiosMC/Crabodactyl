import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import ts from 'typescript';

import { hoconLanguage, json5Language } from '../../resources/scripts/components/elements/editor/editorState';
import { exceedsEditorLimit } from '../../resources/scripts/components/server/files/fileEditorSize';
import { formatFileContents } from '../../resources/scripts/components/server/files/formatFileContents';
import * as helpers from '../../resources/scripts/helpers';

const componentPath = new URL('../../resources/scripts/components/server/files/FileEditContainer.tsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
    fileName: 'FileEditContainer.tsx',
    compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: false,
    },
});
const draftPath = new URL('../../resources/scripts/components/server/files/fileEditorDrafts.ts', import.meta.url);
const draftCode = ts.transpileModule(readFileSync(draftPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
};

const storage = () => {
    const values = new Map();
    return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: (key) => values.delete(key),
    };
};

const elements = (element) => {
    if (!element || typeof element !== 'object') return [];
    if (Array.isArray(element)) return element.flatMap(elements);
    return [element, ...elements(element.props?.children)];
};

const text = (element) => {
    if (typeof element === 'string') return element;
    if (Array.isArray(element)) return element.map(text).join('');
    return element?.props ? text(element.props.children) : '';
};

let mounted;

// Execute the real container with deterministic hooks. The Editor boundary models
// its document/reset contract; routing and network responses remain under test control.
const mount = (
    action = 'edit',
    filename = '/example.txt',
    {
        formatOnSave = false,
        formatter = formatFileContents,
        maxFileEditorSize,
        hash = '',
        sessionStorage: initialStorage,
    } = {},
) => {
    const frames = new Map();
    const reads = [];
    const writes = [];
    const navigations = [];
    const errors = [];
    const successes = [];
    const localStorage = storage();
    const sessionStorage = initialStorage ?? storage();
    const listeners = new Map();
    const window = {
        SiteConfiguration: { maxFileEditorSize },
        addEventListener: (type, handler) => {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(handler);
        },
        removeEventListener: (type, handler) => listeners.get(type)?.delete(handler),
        confirm: () => true,
    };
    const draftModule = {};
    new Function('exports', 'sessionStorage', 'window', draftCode)(draftModule, sessionStorage, window);
    localStorage.setItem('pyro:editor:format-on-save', formatOnSave ? '1' : '0');
    let params = { action, '*': filename };
    let location = { state: null, hash, pathname: `/server/server/files/${action}${filename}` };
    let index = 0;
    let frame;
    let dirty = true;
    let tree;
    let editor;
    let effects = [];
    const sameDeps = (left, right) =>
        left && right && left.length === right.length && left.every((v, i) => Object.is(v, right[i]));
    const memo = (factory, deps) => {
        const slot = index++;
        if (!frame.hooks[slot] || !sameDeps(frame.hooks[slot].deps, deps))
            frame.hooks[slot] = { value: factory(), deps };
        return frame.hooks[slot].value;
    };
    const react = {
        lazy: () => 'Editor',
        useState(initial) {
            const slot = index++;
            const owner = frame;
            const { hooks } = owner;
            if (!hooks[slot]) {
                hooks[slot] = { value: typeof initial === 'function' ? initial() : initial };
                hooks[slot].set = (next) => {
                    if (!owner.active) return;
                    const value = typeof next === 'function' ? next(hooks[slot].value) : next;
                    if (!Object.is(value, hooks[slot].value)) {
                        hooks[slot].value = value;
                        dirty = true;
                    }
                };
            }
            return [hooks[slot].value, hooks[slot].set];
        },
        useRef: (initial) => memo(() => ({ current: initial }), []),
        useMemo: memo,
        useCallback: (callback, deps) => memo(() => callback, deps),
        useEffect(effect, deps) {
            const slot = index++;
            const { hooks } = frame;
            if (!hooks[slot] || !sameDeps(hooks[slot].deps, deps)) {
                const previous = hooks[slot];
                hooks[slot] = { deps, cleanup: previous?.cleanup };
                effects.push(() => {
                    hooks[slot].cleanup?.();
                    hooks[slot].cleanup = effect();
                });
            }
        },
    };
    const jsx = (type, props, key) => ({ type, props, key });
    const store = { server: { data: { id: 'server', uuid: 'server-uuid' } }, files: { directory: '/' } };
    const actions = {
        files: {
            setDirectory: (directory) => {
                store.files.directory = directory;
            },
        },
    };
    const flash = { addError: (error) => errors.push(error), clearFlashes: () => {} };
    const navigate = (path, options) => {
        navigations.push({ path, options });
        if (options?.replace) {
            location = { ...location, state: options.state };
            dirty = true;
        }
    };
    const modules = {
        react,
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'react-router-dom': {
            useParams: () => params,
            useLocation: () => location,
            useNavigate: () => navigate,
        },
        '@/helpers': helpers,
        '@codemirror/language-data': { languages: [] },
        '@gravity-ui/icons': { FolderOpenFill: 'FolderOpenFill', Gear: 'Gear' },
        pathe: { dirname: (path) => path.slice(0, path.lastIndexOf('/')) || '/' },
        sonner: { toast: { success: (message) => successes.push(message), error: () => {} } },
        '@/state/server': {
            ServerContext: {
                useStoreState: (selector) => selector(store),
                useStoreActions: (selector) => selector(actions),
            },
        },
        '@/plugins/useFlash': { default: () => flash },
        '@/api/http': { httpErrorToHuman: (error) => error.message },
        '@/api/server/files/getFileContents': {
            default: (uuid, path) => {
                const request = { uuid, path, ...deferred() };
                reads.push(request);
                return request.promise;
            },
        },
        '@/api/server/files/saveFileContents': {
            default: (uuid, path, content, mode) => {
                const request = { uuid, path, content, mode, ...deferred() };
                writes.push(request);
                return request.promise;
            },
        },
        '@/components/server/files/formatFileContents': { formatFileContents: formatter },
        '@/components/server/files/fileEditorDrafts': draftModule,
        '@/components/server/files/fileEditorSize': { exceedsEditorLimit },
        '@/components/elements/editor/editorState': { hoconLanguage, json5Language },
    };
    const require = (name) => {
        if (modules[name]) return modules[name];
        if (name === '@/components/elements/DropdownMenu')
            return Object.fromEntries(
                ['DropdownMenu', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuTrigger'].map((component) => [
                    component,
                    component,
                ]),
            );
        if (name.startsWith('@/components/')) return { default: name.split('/').at(-1) };
        throw new Error(`Unsupported test dependency: ${name}`);
    };
    const exports = {};
    const Component = new Function(
        'require',
        'exports',
        'localStorage',
        'sessionStorage',
        'window',
        'navigator',
        'setTimeout',
        'clearTimeout',
        'Date',
        `${outputText}\nreturn exports.default;`,
    )(
        require,
        exports,
        localStorage,
        sessionStorage,
        window,
        { platform: 'Linux', userAgent: '' },
        () => 1,
        () => {},
        { now: () => 1000 },
    );
    const cleanFrame = (owner) => {
        owner.active = false;
        for (const hook of owner.hooks) hook?.cleanup?.();
    };
    const resolveTree = (node, path, visited) => {
        if (Array.isArray(node)) return node.map((child, i) => resolveTree(child, `${path}/${i}`, visited));
        if (!node || typeof node !== 'object') return node;
        const identity = `${path}:${node.key ?? ''}`;
        if (typeof node.type === 'function') {
            visited.add(identity);
            if (!frames.has(identity)) frames.set(identity, { hooks: [], active: true });
            frame = frames.get(identity);
            index = 0;
            return resolveTree(node.type(node.props), `${identity}/child`, visited);
        }
        return {
            ...node,
            identity,
            props: { ...node.props, children: resolveTree(node.props?.children, `${identity}/children`, visited) },
        };
    };
    const render = () => {
        for (let pass = 0; dirty; pass++) {
            if (pass > 30) throw new Error('Container effects did not settle');
            dirty = false;
            effects = [];
            const visited = new Set();
            tree = resolveTree({ type: Component, props: {} }, 'root', visited);
            for (const [identity, owner] of frames) {
                if (!visited.has(identity)) {
                    cleanFrame(owner);
                    frames.delete(identity);
                }
            }
            const node = elements(tree).find((element) => element.type === 'Editor');
            if (!node) editor = undefined;
            else {
                if (!editor || editor.identity !== node.identity)
                    editor = {
                        identity: node.identity,
                        initialContent: node.props.initialContent,
                        document: node.props.initialContent ?? '',
                    };
                else if (editor.initialContent !== node.props.initialContent) {
                    editor.initialContent = node.props.initialContent;
                    editor.document = node.props.initialContent ?? '';
                }
                editor.props = node.props;
                const document = editor;
                node.props.fetchContent?.(async () => document.document);
                node.props.bindSetContent?.((value) => {
                    document.document = value;
                    document.props.onContentChanged?.(value);
                });
            }
            for (const effect of effects) effect();
        }
    };
    const settle = async () => {
        for (let pass = 0; pass < 12; pass++) {
            await Promise.resolve();
            render();
        }
        await new Promise((resolve) => setImmediate(resolve));
        render();
    };
    const harness = {
        reads,
        writes,
        navigations,
        errors,
        successes,
        localStorage,
        sessionStorage,
        get editor() {
            return editor;
        },
        get modal() {
            return elements(tree).find((element) => element.type === 'FileNameModal').props;
        },
        get location() {
            return location;
        },
        get directory() {
            return store.files.directory;
        },
        get alerts() {
            return elements(tree)
                .filter((element) => element.props?.role === 'alert')
                .map(text);
        },
        get statuses() {
            return elements(tree)
                .filter((element) => element.props?.role === 'status')
                .map(text);
        },
        beforeUnload() {
            const event = {
                defaultPrevented: false,
                returnValue: undefined,
                preventDefault() {
                    this.defaultPrevented = true;
                },
            };
            for (const handler of listeners.get('beforeunload') ?? []) handler(event);
            return event;
        },
        async type(value) {
            expect(editor).toBeDefined();
            editor.document = value;
            editor.props.onContentChanged?.(value);
            await settle();
        },
        async save() {
            const button = elements(tree).find(
                (element) => element.type === 'ActionButton' && /^Sav(e|ing)/.test(text(element)),
            );
            if (button) button.props.onClick?.();
            await settle();
        },
        async name(path) {
            const promise = elements(tree)
                .find((element) => element.type === 'FileNameModal')
                .props.onFileNamed(path);
            promise?.catch(() => {});
            await settle();
            return { promise };
        },
        async openCreate() {
            elements(tree)
                .find((element) => element.type === 'ActionButton' && text(element) === 'Create File')
                .props.onClick();
            await settle();
        },
        async shortcut() {
            editor.props.onContentSaved();
            await settle();
        },
        async route(nextAction, path, state = null, hash = '') {
            params = { action: nextAction, '*': path };
            location = { state, hash, pathname: `/server/server/files/${nextAction}${path}` };
            dirty = true;
            render();
            await settle();
        },
        settle,
        unmount() {
            for (const owner of frames.values()) cleanFrame(owner);
        },
    };
    mounted = harness;
    render();
    return harness;
};

afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
});

describe('file editor sessions', () => {
    test('does not save an empty document while the initial read is pending', async () => {
        const app = mount('edit', '/slow.txt');
        await app.save();
        expect(app.writes).toHaveLength(0);
        app.reads[0].resolve('original contents');
        await app.settle();
        expect(app.editor.document).toBe('original contents');
        await app.save();
        expect(app.writes[0]).toMatchObject({ content: 'original contents', mode: 'update' });
        app.writes[0].resolve();
        await app.settle();
    });

    test('ignores an old file response that arrives after the current file', async () => {
        const app = mount('edit', '/first.txt');
        await app.route('edit', '/second.txt');
        app.reads.find((read) => read.path === '/second.txt').resolve('second contents');
        await app.settle();
        app.reads.find((read) => read.path === '/first.txt').resolve('late first contents');
        await app.settle();
        expect(app.editor.document).toBe('second contents');
        await app.save();
        expect(app.writes[0]).toMatchObject({ path: '/second.txt', content: 'second contents' });
        app.writes[0].resolve();
        await app.settle();
    });

    test.each([false, true])('preserves typing during a save with formatting %s', async (formatOnSave) => {
        const app = mount('edit', '/config.json', { formatOnSave });
        app.reads[0].resolve('{"value":1}');
        await app.settle();
        const expectedPayload = formatOnSave ? await formatFileContents('{"value":1}', '/config.json') : '{"value":1}';
        await app.save();
        expect(app.writes[0].content).toBe(expectedPayload);
        await app.type('{"value":1,"typedDuringSave":2}');
        app.writes[0].resolve();
        await app.settle();
        expect(app.editor.document).toBe('{"value":1,"typedDuringSave":2}');
    });

    test.each([false, true])(
        'clears the draft and transfers typing during creation with formatting %s',
        async (formatOnSave) => {
            const snapshot = '{"value":1}';
            const latest = '{"value":1,"typedDuringSave":2}';
            const filename = '/created.json';
            const payload = formatOnSave ? await formatFileContents(snapshot, filename) : snapshot;
            const app = mount('new', '', { formatOnSave });
            await app.type(snapshot);
            await app.name(filename);
            expect(app.writes[0]).toMatchObject({ content: payload, mode: 'create' });
            await app.type(latest);
            app.writes[0].resolve();
            await app.settle();
            expect(app.navigations).toHaveLength(1);
            expect(app.sessionStorage.getItem('pyro:editor:draft:server-uuid')).toBeNull();
            await app.route('edit', filename, app.navigations[0].options?.state);
            for (const read of app.reads) read.resolve(payload);
            await app.settle();
            expect(app.editor.document).toBe(latest);
            await app.save();
            expect(app.writes[1]).toMatchObject({
                content: formatOnSave ? await formatFileContents(latest, filename) : latest,
                mode: 'update',
            });
            app.writes[1].resolve();
            await app.settle();
            await app.route('new', '');
            expect(app.editor.document).toBe('');
        },
    );

    test('allows a deliberate save immediately after the preceding save completes', async () => {
        const app = mount();
        app.reads[0].resolve('first edit');
        await app.settle();
        await app.save();
        app.writes[0].resolve();
        await app.settle();
        await app.type('second edit');
        await app.save();
        expect(app.writes).toHaveLength(2);
        expect(app.writes[1].content).toBe('second edit');
        app.writes[1].resolve();
        await app.settle();
    });

    test('resets unsaved text when two different files have equal initial contents', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('same contents');
        await app.settle();
        await app.type('unsaved first edit');
        await app.route('edit', '/second.txt');
        app.reads.find((read) => read.path === '/second.txt').resolve('same contents');
        await app.settle();
        expect(app.editor.document).toBe('same contents');
    });

    test.each(['unsaved edits', ''])('recovers an existing-file draft after navigation (%j)', async (draft) => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('server contents');
        await app.settle();
        expect(app.beforeUnload().defaultPrevented).toBe(false);
        await app.type(draft);
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.route('edit', '/second.txt');
        app.reads[1].resolve('second file');
        await app.settle();
        expect(app.beforeUnload().defaultPrevented).toBe(false);
        await app.route('edit', '/first.txt');
        app.reads[2].resolve('server contents');
        await app.settle();
        expect(app.editor.document).toBe(draft);
        expect(app.statuses.join('')).toContain('Recovered unsaved changes.');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
    });

    test('recovers an existing-file draft after a fresh page load', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('server contents');
        await app.settle();
        await app.type('unsaved edits');
        app.unmount();
        const refreshed = mount('edit', '/first.txt', { sessionStorage: app.sessionStorage });
        refreshed.reads[0].resolve('server contents');
        await refreshed.settle();
        expect(refreshed.editor.document).toBe('unsaved edits');
        expect(refreshed.statuses.join('')).toContain('Recovered unsaved changes.');
    });

    test('clears existing-file recovery and unload protection only after a successful save', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('server contents');
        await app.settle();
        await app.type('edited contents');
        await app.save();
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        app.writes[0].reject(new Error('Write failed'));
        await app.settle();
        expect(app.sessionStorage.getItem('pyro:editor:draft:v1:server-uuid:/first.txt')).toBe('edited contents');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        expect(app.statuses.join('')).toContain('Unsaved changes.');
        await app.save();
        app.writes[1].resolve();
        await app.settle();
        expect(app.sessionStorage.getItem('pyro:editor:draft:v1:server-uuid:/first.txt')).toBeNull();
        expect(app.statuses).toHaveLength(0);
        expect(app.beforeUnload().defaultPrevented).toBe(false);
    });

    test('retains a later Undo to the old baseline when a pending save completes after navigation', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('original');
        await app.settle();
        await app.type('saved snapshot');
        await app.save();
        await app.type('original');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.route('edit', '/second.txt');
        app.reads[1].resolve('second file');
        await app.settle();
        app.writes[0].resolve();
        await app.settle();
        await app.route('edit', '/first.txt');
        app.reads[2].resolve('saved snapshot');
        await app.settle();
        expect(app.editor.document).toBe('original');
        expect(app.statuses.join('')).toContain('Recovered unsaved changes.');
    });

    test('removes recovery that already matches the server so later external edits remain visible', async () => {
        const app = mount('edit', '/first.txt');
        app.sessionStorage.setItem('pyro:editor:draft:v1:server-uuid:/first.txt', 'server contents');
        app.reads[0].resolve('server contents');
        await app.settle();
        expect(app.sessionStorage.getItem('pyro:editor:draft:v1:server-uuid:/first.txt')).toBeNull();
        await app.route('edit', '/second.txt');
        app.reads[1].resolve('second file');
        await app.settle();
        await app.route('edit', '/first.txt');
        app.reads[2].resolve('newer server contents');
        await app.settle();
        expect(app.editor.document).toBe('newer server contents');
        expect(app.statuses).toHaveLength(0);
    });

    test('retains a draft when an older GET resolves after an unmounted save completes', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('original');
        await app.settle();
        await app.type('saved edit');
        await app.save();
        await app.route('edit', '/second.txt');
        app.reads[1].resolve('second file');
        await app.settle();
        await app.route('edit', '/first.txt');
        app.writes[0].resolve();
        await app.settle();
        app.reads[2].resolve('original');
        await app.settle();
        expect(app.editor.document).toBe('saved edit');
    });

    test('keeps drafts across internal navigation and warns when browser storage fails', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('server contents');
        await app.settle();
        app.sessionStorage.setItem = () => {
            throw new Error('Storage is full');
        };
        await app.type('latest edits');
        expect(app.alerts.join('')).toContain('Browser draft storage is unavailable.');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.route('edit', '/second.txt');
        app.reads[1].resolve('second file');
        await app.settle();
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.route('edit', '/first.txt');
        app.reads[2].resolve('server contents');
        await app.settle();
        expect(app.editor.document).toBe('latest edits');
        expect(app.alerts.join('')).toContain('Browser draft storage is unavailable.');
        app.unmount();
        expect(app.beforeUnload().defaultPrevented).toBe(true);
    });

    test('releases memory-only draft unload protection after the file is saved', async () => {
        const app = mount('edit', '/first.txt');
        app.reads[0].resolve('server contents');
        await app.settle();
        app.sessionStorage.setItem = () => {
            throw new Error('Storage is full');
        };
        await app.type('latest edits');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.save();
        app.writes[0].resolve();
        await app.settle();
        expect(app.beforeUnload().defaultPrevented).toBe(false);
        expect(app.statuses).toHaveLength(0);
    });

    test('does not protect a blank new document after all text is erased with storage blocked', async () => {
        const app = mount('new', '');
        app.sessionStorage.setItem = () => {
            throw new Error('Storage is full');
        };
        await app.type('temporary draft');
        expect(app.beforeUnload().defaultPrevented).toBe(true);
        await app.type('');
        expect(app.editor.document).toBe('');
        expect(app.beforeUnload().defaultPrevented).toBe(false);
        expect(app.statuses).toHaveLength(0);
    });

    test('starts a fresh new-file session when there is no saved draft', async () => {
        const app = mount();
        app.reads[0].resolve('previous file');
        await app.settle();
        await app.route('new', '');
        expect(app.editor.document).toBe('');
    });

    test('restores an intentionally empty draft after editing another file', async () => {
        const app = mount('new', '');
        await app.type('temporary text');
        await app.type('');
        await app.route('edit', '/previous.txt');
        app.reads[0].resolve('previous file');
        await app.settle();
        await app.route('new', '');
        expect(app.editor.document).toBe('');
    });

    test.each([409, 500])(
        'retains the creation modal and draft when the server rejects saving (%i)',
        async (status) => {
            const app = mount('new', '');
            await app.type('recoverable draft');
            await app.openCreate();
            const submission = await app.name('/existing.txt');
            expect(app.writes[0]).toMatchObject({
                path: '/existing.txt',
                content: 'recoverable draft',
                mode: 'create',
            });
            const failure = Object.assign(new Error(status === 409 ? 'File already exists' : 'Write failed'), {
                response: { status },
            });
            app.writes[0].reject(failure);
            await expect(submission.promise).rejects.toBe(failure);
            await app.settle();
            expect(app.modal.visible).toBe(true);
            expect(app.editor.document).toBe('recoverable draft');
            expect(app.sessionStorage.getItem('pyro:editor:draft:server-uuid')).toBe('recoverable draft');
            expect(app.navigations).toHaveLength(0);
            expect(app.successes).toHaveLength(0);
            expect(app.errors).toEqual([{ message: failure.message, key: 'files:view' }]);

            const retry = await app.name('/retry.txt');
            expect(app.writes).toHaveLength(2);
            expect(app.writes[1]).toMatchObject({ path: '/retry.txt', content: 'recoverable draft', mode: 'create' });
            app.writes[1].resolve();
            await retry.promise;
            await app.settle();
            expect(app.modal.visible).toBe(false);
            expect(app.navigations).toHaveLength(1);
        },
    );

    test('does not issue duplicate writes when save is invoked while a request is pending', async () => {
        const app = mount();
        app.reads[0].resolve('first edit');
        await app.settle();
        await app.save();
        await app.shortcut();
        await app.save();
        expect(app.writes).toHaveLength(1);
        expect(app.writes[0]).toMatchObject({ content: 'first edit', mode: 'update' });
        app.writes[0].resolve();
        await app.settle();
        expect(app.successes).toHaveLength(1);
    });

    test.each(['new', 'edit'])(
        'ignores completion of a pending %s save after moving to another file',
        async (action) => {
            const original = '{"value":1}';
            await formatFileContents(original, '/earlier.json');
            const app = mount(action, action === 'new' ? '' : '/earlier.json', { formatOnSave: true });
            if (action === 'new') {
                await app.type(original);
                await app.name('/earlier.json');
            } else {
                app.reads[0].resolve(original);
                await app.settle();
                await app.save();
            }
            expect(app.writes).toHaveLength(1);
            expect(app.writes[0].mode).toBe(action === 'new' ? 'create' : 'update');
            await app.route('edit', '/current.txt');
            app.reads.find((read) => read.path === '/current.txt').resolve('current file');
            await app.settle();
            await app.type('current file with unsaved edits');
            app.writes[0].resolve();
            await app.settle();
            expect(app.editor.document).toBe('current file with unsaved edits');
            expect(app.navigations).toHaveLength(0);
            expect(app.successes).toHaveLength(0);
        },
    );

    test('consumes transferred route state once and loads fresh contents on a later visit', async () => {
        const app = mount('new', '');
        await app.type('created contents');
        await app.name('/created.txt');
        app.writes[0].resolve();
        await app.settle();
        const transferred = { ...app.navigations[0].options.state, unrelatedState: 'retained' };
        await app.route('edit', '/created.txt', transferred);
        expect(app.editor.document).toBe('created contents');
        expect(app.reads).toHaveLength(0);
        const consumed = app.location.state;
        expect(consumed).toEqual({ fileEditor: undefined, unrelatedState: 'retained' });
        expect(app.navigations.filter((entry) => entry.options?.replace)).toHaveLength(1);
        await app.route('edit', '/created.txt', consumed);
        expect(app.navigations.filter((entry) => entry.options?.replace)).toHaveLength(1);
        expect(app.reads).toHaveLength(0);

        await app.route('edit', '/other.txt');
        app.reads[0].resolve('other contents');
        await app.settle();
        await app.route('edit', '/created.txt', consumed);
        expect(app.reads).toHaveLength(2);
        expect(app.reads[1].path).toBe('/created.txt');
        app.reads[1].resolve('newer server contents');
        await app.settle();
        expect(app.editor.document).toBe('newer server contents');
    });

    test('preserves typing made while asynchronous formatting is still pending', async () => {
        const formatting = deferred();
        const formatCalls = [];
        const app = mount('edit', '/config.json', {
            formatOnSave: true,
            formatter: (content, filename) => {
                formatCalls.push({ content, filename });
                return formatting.promise;
            },
        });
        app.reads[0].resolve('{"value":1}');
        await app.settle();
        await app.save();
        expect(formatCalls).toEqual([{ content: '{"value":1}', filename: '/config.json' }]);
        expect(app.writes).toHaveLength(0);
        await app.shortcut();
        expect(formatCalls).toHaveLength(1);
        await app.type('{"value":1,"typedDuringFormatting":2}');
        formatting.resolve('{\n    "value": 1\n}');
        await app.settle();
        expect(app.writes[0]).toMatchObject({ content: '{\n    "value": 1\n}', mode: 'update' });
        app.writes[0].resolve();
        await app.settle();
        expect(app.editor.document).toBe('{"value":1,"typedDuringFormatting":2}');
    });

    test('warns when UTF-8 contents exceed the reopen limit without preventing saving', async () => {
        const app = mount('edit', '/text.txt', { maxFileEditorSize: 1 });
        app.reads[0].resolve('a');
        await app.settle();
        expect(app.alerts).toHaveLength(0);
        await app.type('é');
        expect(app.alerts).toHaveLength(1);
        expect(app.alerts[0]).toContain('larger than the editor can reopen');
        await app.save();
        expect(app.writes[0]).toMatchObject({ content: 'é', mode: 'update' });
        app.writes[0].resolve();
        await app.settle();
        await app.type('a');
        expect(app.alerts).toHaveLength(0);
    });

    test('normalises relative directory hashes when opening new-file sessions', async () => {
        const app = mount('new', '', { hash: '#plugins%2Fnested' });
        expect(app.directory).toBe('/plugins/nested');
        expect(app.editor.document).toBe('');
        await app.route('new', '', null, '#other');
        expect(app.directory).toBe('/other');
        expect(app.reads).toHaveLength(0);
    });
});

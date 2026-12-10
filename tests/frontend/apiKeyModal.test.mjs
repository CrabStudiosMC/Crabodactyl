import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import ts from 'typescript';

const fakeKey = 'test-only-api-key-not-a-real-secret';
const componentPath = new URL('../../resources/scripts/components/dashboard/ApiKeyModal.tsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
    fileName: 'ApiKeyModal.tsx',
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

// Run the real modal's click handler with fake transports and timers. This never
// reads or writes the system clipboard and uses no genuine API credentials.
const mount = ({ copyResult = false, secure = true, clipboardAvailable = true, writeTextAvailable = true } = {}) => {
    const copyCalls = [];
    const clipboardCalls = [];
    const successes = [];
    const errors = [];
    const timers = [];
    let resolve;
    let reject;
    const fallback = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    let state;
    let tree;
    const jsx = (type, props) => ({ type, props });
    const modules = {
        react: {
            useContext: () => ({ dismiss() {} }),
            useState: (initial) => {
                state ??= { value: typeof initial === 'function' ? initial() : initial };
                return [
                    state.value,
                    (next) => {
                        state.value = typeof next === 'function' ? next(state.value) : next;
                    },
                ];
            },
        },
        'react/jsx-runtime': { jsx, jsxs: jsx },
        '@/context/ModalContext': { default: 'ModalContext' },
        '@gravity-ui/icons': { Copy: 'Copy', CopyCheck: 'CopyCheck', TriangleExclamation: 'TriangleExclamation' },
        'copy-to-clipboard': {
            default: (value, options) => {
                copyCalls.push({ value, options });
                return copyResult;
            },
        },
        sonner: { toast: { success: (message) => successes.push(message), error: (message) => errors.push(message) } },
        '@/components/elements/ActionButton': { default: 'ActionButton' },
        '@/hoc/asModal': { default: () => (component) => component },
    };
    const clipboard = clipboardAvailable ? {} : undefined;
    if (clipboard && writeTextAvailable) {
        clipboard.writeText = (value) => {
            clipboardCalls.push(value);
            return fallback;
        };
    }
    const Component = new Function(
        'require',
        'exports',
        'window',
        'navigator',
        'setTimeout',
        `${outputText}\nreturn exports.default;`,
    )(
        (name) => {
            if (!modules[name]) throw new Error(`Unsupported test dependency: ${name}`);
            return modules[name];
        },
        {},
        { isSecureContext: secure },
        { clipboard },
        (callback, delay) => timers.push({ callback, delay }),
    );
    const render = () => {
        tree = Component({ apiKey: fakeKey });
    };
    const button = () => elements(tree).find((node) => node.type === 'button');
    render();

    return {
        copyCalls,
        clipboardCalls,
        successes,
        errors,
        resolve,
        reject,
        timers,
        get button() {
            return button();
        },
        get copiedIcon() {
            return elements(button()).some((node) => node.type === 'CopyCheck');
        },
        click() {
            button().props.onClick();
            render();
        },
        async settle() {
            await new Promise((done) => setImmediate(done));
            render();
        },
        expireFeedback() {
            timers[0].callback();
            render();
        },
    };
};

describe('API key modal copying', () => {
    test('copies synchronously and shows temporary feedback without attempting the Clipboard API', () => {
        const app = mount({ copyResult: true });
        app.click();

        expect(app.copyCalls).toEqual([{ value: fakeKey, options: { format: 'text/plain' } }]);
        expect(app.clipboardCalls).toEqual([]);
        expect(app.button.props.title).toBe('Copied');
        expect(app.button.props['aria-label']).toBe('Copied API key');
        expect(app.copiedIcon).toBe(true);
        expect(app.successes).toEqual(['API key copied to clipboard.']);
        expect(app.successes[0]).not.toContain(fakeKey);
        expect(app.errors).toEqual([]);
        expect(app.timers[0].delay).toBe(1500);

        app.expireFeedback();
        expect(app.button.props.title).toBe('Copy to clipboard');
        expect(app.copiedIcon).toBe(false);
    });

    test.each([
        ['insecure context', { secure: false }],
        ['unavailable clipboard', { clipboardAvailable: false }],
        ['unavailable writeText', { writeTextAvailable: false }],
    ])('offers manual copying when the synchronous copy fails with %s', (_name, options) => {
        const app = mount(options);
        app.click();

        expect(app.copyCalls).toHaveLength(1);
        expect(app.clipboardCalls).toEqual([]);
        expect(app.errors).toEqual(['Failed to copy API key. Select the key and copy it manually.']);
        expect(app.successes).toEqual([]);
        expect(app.button.props.title).toBe('Copy to clipboard');
        expect(app.copiedIcon).toBe(false);
    });

    test('uses the secure Clipboard API fallback and waits for success before showing copied feedback', async () => {
        const app = mount();
        app.click();

        expect(app.copyCalls).toHaveLength(1);
        expect(app.clipboardCalls).toEqual([fakeKey]);
        expect(app.successes).toEqual([]);
        expect(app.button.props.title).toBe('Copy to clipboard');
        app.resolve();
        await app.settle();

        expect(app.successes).toEqual(['API key copied to clipboard.']);
        expect(app.errors).toEqual([]);
        expect(app.button.props.title).toBe('Copied');
        expect(app.copiedIcon).toBe(true);
    });

    test('reports a rejected Clipboard API fallback without claiming the key was copied', async () => {
        const app = mount();
        app.click();
        app.reject(new Error('Clipboard permission denied'));
        await app.settle();

        expect(app.copyCalls).toHaveLength(1);
        expect(app.clipboardCalls).toEqual([fakeKey]);
        expect(app.errors).toEqual(['Failed to copy API key. Select the key and copy it manually.']);
        expect(app.successes).toEqual([]);
        expect(app.button.props['aria-label']).toBe('Copy API key to clipboard');
        expect(app.copiedIcon).toBe(false);
        expect(app.timers).toEqual([]);
    });
});

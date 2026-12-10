import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import ts from 'typescript';

const componentPath = new URL('../../resources/scripts/components/dashboard/AccountApiContainer.tsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
    fileName: 'AccountApiContainer.tsx',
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
const text = (node) => {
    if (Array.isArray(node)) return node.map(text).join('');
    return typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : node?.props
          ? text(node.props.children)
          : '';
};

// Exercise the actual component with deferred read-only requests. Child views
// remain boundaries, and effects retain their cleanup behaviour between renders.
const mount = () => {
    const requests = [];
    const creates = [];
    const hooks = [];
    let cursor = 0;
    let dirty = true;
    let effects = [];
    let tree;
    let unmounted = false;
    let postUnmountUpdates = 0;
    const jsx = (type, props) => ({ type, props });
    const schema = {
        shape() {
            return this;
        },
        required() {
            return this;
        },
        min() {
            return this;
        },
    };
    const react = {
        useState(initial) {
            const slot = cursor++;
            if (!hooks[slot]) {
                hooks[slot] = { value: typeof initial === 'function' ? initial() : initial };
                hooks[slot].set = (next) => {
                    if (unmounted) {
                        postUnmountUpdates++;
                        return;
                    }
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
                effects.push(() => {
                    previous?.cleanup?.();
                    hooks[slot] = { deps, cleanup: effect() };
                });
            }
        },
    };
    const modules = {
        react,
        'react/jsx-runtime': { jsx, jsxs: jsx },
        '@gravity-ui/icons': Object.fromEntries(
            ['Copy', 'CopyCheck', 'Eye', 'EyeSlash', 'Key', 'Plus', 'TrashBin'].map((name) => [name, name]),
        ),
        'date-fns': { format: () => 'Formatted date' },
        'easy-peasy': { useStoreActions: () => ({ addError() {}, clearFlashes() {} }) },
        formik: { Field: 'Field', Form: 'Form', Formik: 'Formik' },
        sonner: { toast: { error() {} } },
        yup: { object: () => schema, string: () => schema },
        '@/components/FlashMessageRender': { default: 'FlashMessageRender' },
        '@/components/dashboard/ApiKeyModal': { default: 'ApiKeyModal' },
        '@/components/elements/ActionButton': { default: 'ActionButton' },
        '@/components/elements/Code': { default: 'Code' },
        '@/components/elements/FormikFieldWrapper': { default: 'FormikFieldWrapper' },
        '@/components/elements/Input': { default: 'Input', Textarea: 'Textarea' },
        '@/components/elements/MainPageHeader': { MainPageHeader: 'MainPageHeader' },
        '@/components/elements/PageContentBlock': { default: 'PageContentBlock' },
        '@/components/elements/SpinnerOverlay': { default: 'SpinnerOverlay' },
        '@/components/elements/dialog': { Dialog: { Confirm: 'ConfirmDialog' } },
        '@/api/account/createApiKey': {
            default: (description, allowedIps) =>
                new Promise((resolve, reject) => {
                    creates.push({ description, allowedIps, resolve, reject });
                }),
        },
        '@/api/account/deleteApiKey': { default: () => Promise.resolve() },
        '@/api/account/getApiKeys': {
            default: () =>
                new Promise((resolve, reject) => {
                    requests.push({ resolve, reject });
                }),
        },
        '@/api/http': { httpErrorToHuman: (error) => error.message },
        '@/plugins/useFlash': { useFlashKey: () => ({ clearAndAddHttpError() {} }) },
    };
    const Component = new Function('require', 'exports', `${outputText}\nreturn exports.default;`)((name) => {
        if (!modules[name]) throw new Error(`Unsupported test dependency: ${name}`);
        return modules[name];
    }, {});
    const render = () => {
        for (let pass = 0; dirty; pass++) {
            if (pass > 20) throw new Error('API key effects did not settle');
            dirty = false;
            cursor = 0;
            effects = [];
            tree = Component();
            effects.forEach((effect) => effect());
        }
    };
    const retry = () => elements(tree).find((node) => node.type === 'ActionButton' && text(node) === 'Retry');
    render();

    return {
        requests,
        creates,
        render() {
            dirty = true;
            render();
        },
        async settle() {
            await new Promise((resolve) => setImmediate(resolve));
            if (!unmounted) render();
        },
        get loading() {
            return elements(tree).some((node) => node.type === 'SpinnerOverlay' && node.props.visible);
        },
        get alerts() {
            return elements(tree)
                .filter((node) => node.props?.role === 'alert')
                .map(text);
        },
        get content() {
            return text(tree);
        },
        get hasRetry() {
            return !!retry();
        },
        get keyModal() {
            return elements(tree).find((node) => node.type === 'ApiKeyModal').props;
        },
        create(values) {
            const header = elements(tree).find((node) => node.type === 'MainPageHeader');
            header.props.titleChildren.props.onClick();
            render();
            const form = elements(tree).find((node) => node.type === 'Formik');
            form.props.onSubmit(values, { resetForm() {}, setSubmitting() {} });
            render();
        },
        retry() {
            retry().props.onClick();
            render();
        },
        unmount() {
            hooks.forEach((hook) => hook?.cleanup?.());
            unmounted = true;
        },
        get postUnmountUpdates() {
            return postUnmountUpdates;
        },
    };
};

describe('API key list request recovery', () => {
    test('creating a key after a failed list load preserves recovery until the complete list is fetched', async () => {
        const app = mount();
        const existingKey = { identifier: 'existing-key', description: 'Existing integration', lastUsedAt: null };
        const newKey = { identifier: 'new-key', description: 'New integration', lastUsedAt: null };
        app.requests[0].reject(new Error('Connection unavailable'));
        await app.settle();

        app.create({ description: newKey.description, allowedIps: '' });
        expect(app.creates).toHaveLength(1);
        app.creates[0].resolve({ ...newKey, secretToken: 'test-only-secret' });
        await app.settle();

        expect(app.keyModal.visible).toBe(true);
        expect(app.keyModal.apiKey).toBe('new-keytest-only-secret');
        expect(app.alerts).toEqual(['Connection unavailable']);
        expect(app.hasRetry).toBe(true);
        expect(app.content).not.toContain(newKey.description);

        app.retry();
        expect(app.requests).toHaveLength(2);
        expect(app.loading).toBe(true);
        app.requests[1].resolve([existingKey, newKey]);
        await app.settle();

        expect(app.loading).toBe(false);
        expect(app.alerts).toEqual([]);
        expect(app.hasRetry).toBe(false);
        expect(app.content).toContain(existingKey.description);
        expect(app.content).toContain(newKey.description);
        expect(app.content).toContain('2 keys');
    });

    test.each([
        ['an empty list', []],
        ['existing keys', [{ identifier: 'test-key', description: 'Build automation', lastUsedAt: null }]],
    ])('ends failed loading and retries successfully with %s', async (_name, keys) => {
        const app = mount();
        expect(app.requests).toHaveLength(1);
        expect(app.loading).toBe(true);

        app.requests[0].reject(new Error('Connection unavailable'));
        await app.settle();
        expect(app.loading).toBe(false);
        expect(app.alerts).toEqual(['Connection unavailable']);
        expect(app.hasRetry).toBe(true);
        expect(app.content).not.toContain('No API keys yet');

        app.render();
        expect(app.alerts).toEqual(['Connection unavailable']);
        app.retry();
        expect(app.requests).toHaveLength(2);
        expect(app.loading).toBe(true);
        expect(app.alerts).toEqual([]);
        expect(app.hasRetry).toBe(false);

        app.requests[1].resolve(keys);
        await app.settle();
        expect(app.loading).toBe(false);
        expect(app.alerts).toEqual([]);
        expect(app.hasRetry).toBe(false);
        expect(app.content).toContain(keys.length ? 'Build automation' : 'No API keys yet');
    });

    test.each(['resolve', 'reject'])('ignores a request that %ss after unmount', async (outcome) => {
        const app = mount();
        app.unmount();
        app.requests[0][outcome](outcome === 'resolve' ? [] : new Error('Late failure'));
        await app.settle();
        expect(app.postUnmountUpdates).toBe(0);
    });
});

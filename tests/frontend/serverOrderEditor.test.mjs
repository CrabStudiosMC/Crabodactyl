import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import ts from 'typescript';

const componentPath = new URL('../../resources/scripts/components/dashboard/ServerOrderEditor.tsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(componentPath, 'utf8'), {
    fileName: 'ServerOrderEditor.tsx',
    compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: false,
    },
});

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
};

const elements = (node) => {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!node || typeof node !== 'object') return [];
    return [node, ...elements(node.props?.children)];
};
const text = (node) => {
    if (Array.isArray(node)) return node.map(text).join('');
    return typeof node === 'string' ? node : node?.props ? text(node.props.children) : '';
};

// Exercise the actual parent component and its Motion callbacks. Child rendering
// and network completion are controlled boundaries; animation is checked in-browser.
const mount = async () => {
    const servers = ['a', 'b', 'c'].map((uuid) => ({ uuid, name: `Server ${uuid}` }));
    const writes = [];
    const busy = [];
    const dragStarts = [];
    const onBusyChange = (value) => busy.push(value);
    const hooks = [];
    let cursor = 0;
    let dirty = true;
    let effects = [];
    let tree;
    const react = {
        useState(initial) {
            const slot = cursor++;
            if (!hooks[slot]) {
                hooks[slot] = { value: typeof initial === 'function' ? initial() : initial };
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
        useRef(initial) {
            const slot = cursor++;
            hooks[slot] ??= { current: initial };
            return hooks[slot];
        },
        useEffect(effect, deps) {
            const slot = cursor++;
            if (!hooks[slot] || deps.some((value, index) => !Object.is(value, hooks[slot].deps[index]))) {
                hooks[slot] = { deps };
                effects.push(effect);
            }
        },
    };
    const jsx = (type, props, key) => ({ type, props, key });
    const modules = {
        react,
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'motion/react': {
            Reorder: { Group: 'ReorderGroup', Item: 'ReorderItem' },
            useReducedMotion: () => false,
            useDragControls: () => ({ start: (event) => dragStarts.push(event) }),
        },
        '@gravity-ui/icons': { Grip: 'Grip' },
        '@/components/dashboard/ServerRow': { default: 'ServerRow' },
        '@/components/elements/Spinner': { default: 'Spinner' },
        '@/api/http': { httpErrorToHuman: (error) => error.message },
        '@/api/serverOrder': {
            getServersForReordering: async () => servers,
            createServerOrderSaver: () => (order) => {
                const request = { order, ...deferred() };
                writes.push(request);
                return request.promise;
            },
        },
    };
    const Component = new Function(
        'require',
        'exports',
        'requestAnimationFrame',
        `${outputText}\nreturn exports.default;`,
    )(
        (name) => {
            if (!modules[name]) throw new Error(`Unsupported test dependency: ${name}`);
            return modules[name];
        },
        {},
        (callback) => callback(),
    );
    const render = () => {
        for (let pass = 0; dirty; pass++) {
            if (pass > 20) throw new Error('Editor effects did not settle');
            dirty = false;
            cursor = 0;
            effects = [];
            tree = Component({ rootAdmin: false, onBusyChange });
            effects.forEach((effect) => effect());
        }
    };
    const settle = async () => {
        await new Promise((resolve) => setImmediate(resolve));
        render();
    };
    const group = () => elements(tree).find((node) => node.type === 'ReorderGroup');
    const item = (uuid) => elements(tree).find((node) => node.props?.server?.uuid === uuid);
    const run = (callback) => {
        callback();
        render();
    };
    render();
    await settle();

    return {
        writes,
        busy,
        dragStarts,
        settle,
        renderItem: (uuid) => {
            const node = item(uuid);
            return node.type(node.props);
        },
        get order() {
            return group().props.values.map(({ uuid }) => uuid);
        },
        get alerts() {
            return elements(tree)
                .filter((node) => node.props?.role === 'alert')
                .map(text);
        },
        start: (uuid) => run(() => item(uuid).props.onDragStart()),
        cross: (order) => run(() => group().props.onReorder(order.map((uuid) => servers.find((s) => s.uuid === uuid)))),
        end: (uuid) => run(() => item(uuid).props.onDragEnd()),
        move: (uuid, direction) => run(() => item(uuid).props.onMove(direction)),
    };
};

describe('server order editor autosave', () => {
    test('restricts drag initiation and touch suppression to the grip', async () => {
        const app = await mount();
        const row = app.renderItem('a');

        expect(row.props.dragListener).toBe(false);
        expect(row.props.onPointerDown).toBeUndefined();
        expect(row.props.className.split(' ')).not.toContain('touch-none');
        expect(row.props.tabIndex).toBeUndefined();

        const grip = elements(row).find((node) => node.type === 'button');
        expect(grip.props.className.split(' ')).toContain('touch-none');
        expect(grip.props['aria-label']).toBe('Reorder Server a');
        const pointer = { pointerType: 'touch', pointerId: 1 };
        grip.props.onPointerDown(pointer);
        expect(app.dragStarts).toEqual([pointer]);
        expect(app.writes).toHaveLength(0);
    });

    test('keeps keyboard reordering on the grip without a second card handler', async () => {
        const app = await mount();
        const row = app.renderItem('a');
        expect(row.props.onKeyDown).toBeUndefined();
        const grip = elements(row).find((node) => node.type === 'button');
        let prevented = 0;
        let focused = 0;
        grip.props.onKeyDown({
            key: 'ArrowDown',
            preventDefault: () => prevented++,
            currentTarget: { focus: () => focused++ },
        });
        await app.settle();

        expect(app.order).toEqual(['b', 'a', 'c']);
        expect(app.writes.map(({ order }) => order)).toEqual([['b', 'a', 'c']]);
        expect(prevented).toBe(1);
        expect(focused).toBe(1);
        app.writes[0].resolve();
        await app.settle();
    });

    test('keeps drag previews local and saves once when the drag ends', async () => {
        const app = await mount();
        expect(app.busy.at(-1)).toBe(false);

        app.start('a');
        app.cross(['b', 'a', 'c']);
        app.cross(['b', 'c', 'a']);
        expect(app.order).toEqual(['b', 'c', 'a']);
        expect(app.writes).toHaveLength(0);
        expect(app.busy.at(-1)).toBe(true);

        app.end('a');
        expect(app.writes.map(({ order }) => order)).toEqual([['b', 'c', 'a']]);
        expect(app.busy.at(-1)).toBe(true);
        app.writes[0].resolve();
        await app.settle();
        expect(app.busy.at(-1)).toBe(false);
    });

    test('automatically saves keyboard moves and ignores moves beyond the list boundary', async () => {
        const app = await mount();
        app.move('a', -1);
        expect(app.writes).toHaveLength(0);

        app.move('b', 1);
        expect(app.order).toEqual(['a', 'c', 'b']);
        expect(app.writes[0].order).toEqual(['a', 'c', 'b']);
        app.writes[0].resolve();
        await app.settle();
        expect(app.busy.at(-1)).toBe(false);
    });

    test('restores the confirmed order when the latest save fails', async () => {
        const app = await mount();
        app.move('b', 1);
        app.writes[0].resolve();
        await app.settle();
        app.move('a', 1);
        app.writes[1].reject(new Error('Connection failed'));
        await app.settle();

        expect(app.order).toEqual(['a', 'c', 'b']);
        expect(app.alerts).toHaveLength(1);
        expect(app.alerts[0]).toContain('previous order has been restored');
        expect(app.alerts[0]).toContain('Connection failed');
        expect(app.busy.at(-1)).toBe(false);
    });

    test('does not let an earlier failure overwrite a newer committed move', async () => {
        const app = await mount();
        app.move('a', 1);
        app.move('a', 1);
        app.writes[0].reject(new Error('Earlier save failed'));
        await app.settle();

        expect(app.order).toEqual(['b', 'c', 'a']);
        expect(app.alerts).toEqual([]);
        expect(app.busy.at(-1)).toBe(true);
        app.writes[1].resolve();
        await app.settle();
        expect(app.order).toEqual(['b', 'c', 'a']);
        expect(app.busy.at(-1)).toBe(false);
    });

    test('defers an earlier failure during a new drag and saves the changed drop order', async () => {
        const app = await mount();
        app.move('a', 1);
        app.start('c');
        app.cross(['c', 'b', 'a']);
        app.writes[0].reject(new Error('Earlier save failed'));
        await app.settle();

        expect(app.order).toEqual(['c', 'b', 'a']);
        expect(app.alerts).toEqual([]);
        expect(app.busy.at(-1)).toBe(true);
        app.end('c');
        expect(app.writes).toHaveLength(2);
        expect(app.writes[1].order).toEqual(['c', 'b', 'a']);
        app.writes[1].resolve();
        await app.settle();
        expect(app.order).toEqual(['c', 'b', 'a']);
        expect(app.alerts).toEqual([]);
        expect(app.busy.at(-1)).toBe(false);
    });

    test('restores a deferred failure after a new drag returns to its starting order', async () => {
        const app = await mount();
        app.move('a', 1);
        app.start('c');
        app.cross(['c', 'b', 'a']);
        app.writes[0].reject(new Error('Earlier save failed'));
        await app.settle();
        expect(app.order).toEqual(['c', 'b', 'a']);
        expect(app.alerts).toEqual([]);

        app.cross(['b', 'a', 'c']);
        app.end('c');
        expect(app.order).toEqual(['a', 'b', 'c']);
        expect(app.writes).toHaveLength(1);
        expect(app.alerts[0]).toContain('Earlier save failed');
        expect(app.busy.at(-1)).toBe(false);
    });
});

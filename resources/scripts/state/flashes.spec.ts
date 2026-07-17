import { expect, mock, spyOn, test } from 'bun:test';
import { createStore } from 'easy-peasy';

mock.module('@/api/http', () => ({
    httpErrorToHuman: (error: Error) => error.message,
}));
mock.module('sonner', () => ({
    toast: {
        success: mock(() => undefined),
        warning: mock(() => undefined),
        info: mock(() => undefined),
        error: mock(() => undefined),
    },
}));

const { default: flashes } = await import('@/state/flashes');

test('HTTP flash errors are rendered without logging the original payload', () => {
    const consoleError = spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createStore({ flashes });

    store.getActions().flashes.clearAndAddHttpError({
        error: new Error('authentication-payload-secret'),
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(store.getState().flashes.items[0]?.message).toBe('authentication-payload-secret');

    consoleError.mockRestore();
});

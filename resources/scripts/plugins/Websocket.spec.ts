import { expect, mock, spyOn, test } from 'bun:test';

import { Websocket } from '@/plugins/Websocket';

type WebsocketInternals = {
    timer: ReturnType<typeof setTimeout> | null;
    socket: { close: (code?: number, reason?: string) => void } | null;
};

test('close cancels reconnect work and releases the socket', () => {
    const websocket = new Websocket();
    const internals = websocket as unknown as WebsocketInternals;
    const timer = setTimeout(() => undefined, 60_000);
    const close = mock(() => undefined);
    const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');

    internals.timer = timer;
    internals.socket = { close };

    websocket.close(1000, 'offscreen');

    expect(clearTimeoutSpy).toHaveBeenCalledWith(timer);
    expect(close).toHaveBeenCalledWith(1000, 'offscreen');
    expect(internals.timer).toBeNull();
    expect(internals.socket).toBeNull();

    clearTimeoutSpy.mockRestore();
});

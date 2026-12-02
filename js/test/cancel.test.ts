import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCheckout } from '../src/createCheckout';
import { CheckoutInstance, type InstanceTransport } from '../src/CheckoutInstance';
import { PROTOCOL_MAJOR, PROTOCOL_NAME, type CheckoutError } from '@sunbay/checkout-sdk-protocol';

/** createCheckout({ signal }) cancellation tests (fake timers, mock transport). */

interface Rig {
    transport: InstanceTransport;
    createHiddenIframe: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    sendHello: () => void;
    resolveInit: () => void;
    factory: ReturnType<typeof vi.fn>;
}

function makeRig(): Rig {
    let helloHandler: ((raw: unknown) => void) | undefined;
    let resolveInitFn: (v: unknown) => void = () => {};
    const createHiddenIframe = vi.fn();
    const destroy = vi.fn();
    const transport = {
        request: () =>
            new Promise((resolve) => {
                resolveInitFn = resolve;
            }),
        on: () => {},
        off: () => {},
        onHello: (h: (raw: unknown) => void) => {
            helloHandler = h;
        },
        setRuntimeId: () => {},
        createHiddenIframe,
        destroy,
    } as unknown as InstanceTransport;
    return {
        transport,
        createHiddenIframe,
        destroy,
        factory: vi.fn(() => transport),
        sendHello: () =>
            helloHandler?.({
                protocol: PROTOCOL_NAME,
                kind: 'hello',
                runtimeId: 'rt_1',
                supportedMajorVersions: [PROTOCOL_MAJOR],
                capabilities: ['card'],
            }),
        resolveInit: () =>
            resolveInitFn({
                capabilities: ['card'],
                session: { sessionId: 'sess_1' },
            }),
    };
}

function opts(rig: Rig, signal?: AbortSignal) {
    return {
        sessionId: 'sess_1',
        checkoutClientSecret: 'ccs_secret_value',
        hostOrigin: 'https://checkout.sunbay-dev.com',
        signal,
        __transportFactory: rig.factory,
    };
}

async function caught(p: Promise<unknown>): Promise<CheckoutError> {
    try {
        await p;
    } catch (e) {
        return e as CheckoutError;
    }
    throw new Error('expected rejection');
}

function expectCancelled(err: CheckoutError): void {
    expect(err.code).toBe('CANCELLED');
    expect(err.category).toBe('runtime');
    expect(err.message).toBe('createCheckout was cancelled');
    expect(err.message).not.toContain('ccs_secret_value');
    expect(typeof err.errorId).toBe('string');
}

describe('createCheckout signal', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('rejects with CANCELLED and creates no iframe when the signal is already aborted', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        ac.abort();
        expectCancelled(await caught(createCheckout(opts(rig, ac.signal))));
        expect(rig.factory).not.toHaveBeenCalled();
        expect(rig.createHiddenIframe).not.toHaveBeenCalled();
    });

    it('aborting during the handshake destroys the transport immediately and rejects CANCELLED', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        const p = caught(createCheckout(opts(rig, ac.signal)));
        await vi.advanceTimersByTimeAsync(1000);
        expect(rig.destroy).not.toHaveBeenCalled();
        ac.abort();
        expect(rig.destroy).toHaveBeenCalledTimes(1);
        expectCancelled(await p);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(rig.destroy).toHaveBeenCalledTimes(1);
    });

    it('aborting during initialize destroys the transport and rejects CANCELLED', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        const p = caught(createCheckout(opts(rig, ac.signal)));
        await vi.advanceTimersByTimeAsync(10);
        rig.sendHello();
        await vi.advanceTimersByTimeAsync(10);
        ac.abort();
        expect(rig.destroy).toHaveBeenCalledTimes(1);
        expectCancelled(await p);
        rig.resolveInit();
        await vi.advanceTimersByTimeAsync(10);
        expect(rig.destroy).toHaveBeenCalledTimes(1);
    });

    it('an abort in the same tick as the initialize response still rejects CANCELLED and builds no instance', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        const p = caught(createCheckout(opts(rig, ac.signal)));
        await vi.advanceTimersByTimeAsync(10);
        rig.sendHello();
        await vi.advanceTimersByTimeAsync(10);
        // The response wins the race, then the abort fires before the continuation runs.
        rig.resolveInit();
        ac.abort();
        expectCancelled(await p);
        expect(rig.destroy).toHaveBeenCalledTimes(1);
    });

    it('aborting after the instance resolved does not destroy the instance', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        const p = createCheckout(opts(rig, ac.signal));
        await vi.advanceTimersByTimeAsync(10);
        rig.sendHello();
        await vi.advanceTimersByTimeAsync(10);
        rig.resolveInit();
        const inst = await p;
        expect(inst).toBeInstanceOf(CheckoutInstance);
        ac.abort();
        expect(rig.destroy).not.toHaveBeenCalled();
    });

    it('removes its abort listener after settling', async () => {
        const rig = makeRig();
        const ac = new AbortController();
        const remove = vi.spyOn(ac.signal, 'removeEventListener');
        const p = createCheckout(opts(rig, ac.signal));
        await vi.advanceTimersByTimeAsync(10);
        rig.sendHello();
        await vi.advanceTimersByTimeAsync(10);
        rig.resolveInit();
        await p;
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    });

    it('without a signal behaves as before', async () => {
        const rig = makeRig();
        const p = caught(createCheckout(opts(rig)));
        await vi.advanceTimersByTimeAsync(15_001);
        const err = await p;
        expect(err.code).toBe('RUNTIME_LOAD_FAILED');
        expect(rig.destroy).toHaveBeenCalledTimes(1);
    });
});

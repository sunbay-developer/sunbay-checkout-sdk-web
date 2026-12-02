import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_MAJOR, PROTOCOL_NAME } from '@sunbay/checkout-sdk-protocol';
import { act, cleanup, render } from './support/rtl';
import { IS_STRICT_DOUBLE_EFFECT } from './support/rtl';
import { CardElement, CardNumberElement, CheckoutProvider, useConfirm } from '../src';
import type { CheckoutError, PaymentOutcome } from '../src';

/**
 * Integration with the REAL `@sunbay/checkout-sdk-js` (`createCheckout`, `CheckoutInstance`,
 * `CheckoutElement`): no module mock. Only the transport is replaced, through the js
 * `__transportFactory` option, which the Provider passes through untouched.
 */

type Handler = (payload: unknown) => void;

interface FakeTransport {
    requests: Array<{ name: string; payload: Record<string, unknown> }>;
    destroy: ReturnType<typeof vi.fn>;
    emit(event: string, payload: unknown): void;
}

function createRig() {
    const transports: FakeTransport[] = [];
    const factory = () => {
        const handlers = new Map<string, Set<Handler>>();
        let helloHandler: Handler | undefined;
        const transport: FakeTransport & Record<string, unknown> = {
            requests: [],
            destroy: vi.fn(),
            emit(event, payload) {
                handlers.get(event)?.forEach((h) => h(payload));
            },
            request(name: string, payload: Record<string, unknown>) {
                transport.requests.push({ name, payload });
                if (name === 'initialize') {
                    return Promise.resolve({ capabilities: ['card'], session: { sessionId: 'sess_1' } });
                }
                return Promise.resolve({ accepted: true });
            },
            on(event: string, handler: Handler) {
                if (!handlers.has(event)) handlers.set(event, new Set());
                handlers.get(event)!.add(handler);
            },
            off(event: string, handler: Handler) {
                handlers.get(event)?.delete(handler);
            },
            onHello(handler: Handler) {
                helloHandler = handler;
            },
            setRuntimeId() {},
            createHiddenIframe() {
                // The runtime answers the handshake asynchronously.
                void Promise.resolve().then(() =>
                    helloHandler?.({
                        protocol: PROTOCOL_NAME,
                        kind: 'hello',
                        runtimeId: `rt_${transports.length}`,
                        supportedMajorVersions: [PROTOCOL_MAJOR],
                        capabilities: ['card'],
                    }),
                );
            },
        };
        transports.push(transport);
        return transport;
    };
    return { transports, factory };
}

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function options(factory: unknown) {
    return {
        sessionId: 'sess_1',
        checkoutClientSecret: 'cs_test_x',
        hostOrigin: 'https://checkout.sunbay-dev.com',
        // Internal js option: not in the Provider's public type, passed through at runtime.
        __transportFactory: factory,
    } as never;
}

function elementIdOf(transport: FakeTransport, index = 0): string {
    const created = transport.requests.filter((r) => r.name === 'createElement');
    return created[index].payload.elementId as string;
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('integration with the real js runtime', () => {
    it('handshakes, initializes, creates and mounts a CardElement and reaches elementReady', async () => {
        const rig = createRig();
        const onReady = vi.fn();
        render(
            <CheckoutProvider options={options(rig.factory)}>
                <CardElement onReady={onReady} />
            </CheckoutProvider>,
        );
        await flush();

        expect(rig.transports).toHaveLength(1);
        const t = rig.transports[0];
        expect(t.requests.map((r) => r.name)).toEqual(['initialize', 'createElement']);
        expect(t.requests[0].payload.sessionId).toBe('sess_1');
        expect(document.querySelector('iframe')).not.toBeNull();

        act(() => t.emit('elementReady', { elementId: elementIdOf(t) }));
        expect(onReady).toHaveBeenCalledTimes(1);
    });

    it('Strict Mode create/cancel/create leaves exactly one live transport', async () => {
        const rig = createRig();
        render(
            <StrictMode>
                <CheckoutProvider options={options(rig.factory)}>
                    <CardElement />
                </CheckoutProvider>
            </StrictMode>,
        );
        await flush();

        const live = rig.transports.filter((t) => t.destroy.mock.calls.length === 0);
        expect(live).toHaveLength(1);
        const destroyed = rig.transports.filter((t) => t.destroy.mock.calls.length > 0);
        expect(rig.transports).toHaveLength(IS_STRICT_DOUBLE_EFFECT ? 2 : 1);
        expect(destroyed).toHaveLength(IS_STRICT_DOUBLE_EFFECT ? 1 : 0);
        destroyed.forEach((t) => expect(t.destroy).toHaveBeenCalledTimes(1));
        // The live transport is the one that carried the Element.
        expect(live[0].requests.some((r) => r.name === 'createElement')).toBe(true);
    });

    it('destroys the transport when the Provider unmounts', async () => {
        const rig = createRig();
        const view = render(
            <CheckoutProvider options={options(rig.factory)}>
                <CardElement />
            </CheckoutProvider>,
        );
        await flush();
        view.unmount();
        expect(rig.transports[0].destroy).toHaveBeenCalledTimes(1);
    });

    it('reports ELEMENT_CONFLICT between CardElement and CardNumberElement through onLoadError', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const rig = createRig();
        const onLoadError = vi.fn();
        render(
            <CheckoutProvider options={options(rig.factory)}>
                <CardElement />
                <CardNumberElement onLoadError={onLoadError} />
            </CheckoutProvider>,
        );
        await flush();

        expect(onLoadError).toHaveBeenCalledTimes(1);
        expect((onLoadError.mock.calls[0][0] as CheckoutError).code).toBe('ELEMENT_CONFLICT');
        // Only the winning Element reached the runtime.
        const t = rig.transports[0];
        expect(t.requests.filter((r) => r.name === 'createElement')).toHaveLength(1);
    });

    it('useConfirm resolves with the outcome delivered by paymentResult', async () => {
        const rig = createRig();
        let confirm!: () => Promise<PaymentOutcome>;
        function Pay(): ReactNode {
            confirm = useConfirm().confirm;
            return null;
        }
        render(
            <CheckoutProvider options={options(rig.factory)}>
                <Pay />
            </CheckoutProvider>,
        );
        await flush();

        const t = rig.transports[0];
        let outcome: PaymentOutcome | undefined;
        await act(async () => {
            const pending = confirm().then((o) => {
                outcome = o;
            });
            await Promise.resolve();
            const op = t.requests.find((r) => r.name === 'confirm');
            expect(op).toBeDefined();
            t.emit('paymentResult', {
                operationId: op!.payload.operationId,
                method: 'CARD',
                outcome: { status: 'succeeded', operationId: op!.payload.operationId },
            });
            await pending;
        });
        expect(outcome).toMatchObject({ status: 'succeeded' });
    });
});

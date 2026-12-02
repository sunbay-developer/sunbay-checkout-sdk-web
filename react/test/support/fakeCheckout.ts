import { vi } from 'vitest';
import type { Mock } from 'vitest';

type Handler = (payload: unknown) => void;

export interface FakeInstance {
    create: Mock;
    confirm: Mock;
    on: Mock;
    off: Mock;
    updateCheckout: Mock;
    destroy: Mock;
    /** Handlers currently registered through `on` (per event). */
    handlers: Map<string, Set<Handler>>;
}

interface PendingCall {
    options: { signal?: AbortSignal } & Record<string, unknown>;
    resolve: (instance: FakeInstance) => void;
    reject: (err: unknown) => void;
    settled: boolean;
}

export interface FakeCheckout {
    createCheckoutMock: Mock;
    /** Default instance resolved by `resolve()`. */
    instance: FakeInstance;
    /** Every call made to `createCheckout`, in order. */
    calls: PendingCall[];
    createInstance(): FakeInstance;
    /** Resolve the latest pending call (default: with `instance`). */
    resolve(instance?: FakeInstance): void;
    /** Reject the latest pending call. */
    reject(err: unknown): void;
    /** Emit an event to every handler registered on `target` (default: `instance`). */
    emit(event: string, payload?: unknown, target?: FakeInstance): void;
    /** When true, aborting the signal does not reject the pending call (simulates a late result). */
    ignoreAbort: boolean;
    /** Warnings replayed once to the first `warning` listener of each instance (mirrors js). */
    initialWarnings: unknown[];
    /** Signal passed to the latest call. */
    signal(): AbortSignal | undefined;
}

let current: FakeCheckout | null = null;

/** Build the replacement module for `vi.mock('@sunbay/checkout-sdk-js')`, keeping real exports. */
export function mockModule(actual: Record<string, unknown>): Record<string, unknown> {
    return {
        ...actual,
        createCheckout: (...args: unknown[]) => {
            if (!current) {
                throw new Error('createFakeCheckout() was not called');
            }
            return current.createCheckoutMock(...args);
        },
    };
}

export function createFakeCheckout(): FakeCheckout {
    const calls: PendingCall[] = [];

    const createInstance = (): FakeInstance => {
        const handlers = new Map<string, Set<Handler>>();
        let replayed = false;
        return {
            handlers,
            create: vi.fn(),
            confirm: vi.fn(),
            on: vi.fn((event: string, handler: Handler) => {
                if (!handlers.has(event)) {
                    handlers.set(event, new Set());
                }
                handlers.get(event)!.add(handler);
                if (event === 'warning' && !replayed) {
                    replayed = true;
                    fake.initialWarnings.forEach((w) => handler(w));
                }
            }),
            off: vi.fn((event: string, handler: Handler) => {
                handlers.get(event)?.delete(handler);
            }),
            updateCheckout: vi.fn(() => Promise.resolve()),
            destroy: vi.fn(),
        };
    };

    const instance = createInstance();

    const createCheckoutMock = vi.fn((options: PendingCall['options']) => {
        return new Promise<FakeInstance>((resolve, reject) => {
            const call: PendingCall = { options, resolve, reject, settled: false };
            const settle = <T>(fn: (v: T) => void) => (v: T) => {
                if (!call.settled) {
                    call.settled = true;
                    fn(v);
                }
            };
            call.resolve = settle(resolve);
            call.reject = settle(reject);
            calls.push(call);
            options.signal?.addEventListener('abort', () => {
                if (fake.ignoreAbort) {
                    return;
                }
                call.reject({
                    code: 'CANCELLED',
                    category: 'runtime',
                    message: 'createCheckout was cancelled',
                    errorId: 'fake-error-id',
                });
            });
        });
    });

    const latest = () => {
        const call = calls[calls.length - 1];
        if (!call) {
            throw new Error('createCheckout was not called');
        }
        return call;
    };

    const fake: FakeCheckout = {
        createCheckoutMock,
        instance,
        calls,
        createInstance,
        resolve: (inst = instance) => latest().resolve(inst),
        reject: (err) => latest().reject(err),
        emit: (event, payload, target = instance) => {
            target.handlers.get(event)?.forEach((h) => h(payload));
        },
        ignoreAbort: false,
        initialWarnings: [],
        signal: () => latest().options.signal,
    };
    current = fake;
    return fake;
}

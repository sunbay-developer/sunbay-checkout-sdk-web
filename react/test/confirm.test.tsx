import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import { useConfirm } from '../src/hooks/useConfirm';
import { createFakeCheckout } from './support/fakeCheckout';
import type { FakeCheckout } from './support/fakeCheckout';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
});

const tracker = vi.hoisted(() => ({
    on: false,
    setters: [] as Array<{ mock: { calls: unknown[] } }>,
}));

vi.mock('react', async () => {
    const actual = await vi.importActual<typeof import('react')>('react');
    return {
        ...actual,
        // Wraps state setters created while `tracker.on` is set so tests can count updates.
        useState: ((init: unknown) => {
            const [value, set] = (actual.useState as any)(init);
            if (!tracker.on) {
                return [value, set];
            }
            const spy = vi.fn(set);
            tracker.setters.push(spy);
            return [value, spy];
        }) as typeof actual.useState,
    };
});

let fake: FakeCheckout;

const options = { sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const };

function wrapper({ children }: { children?: ReactNode }) {
    return <CheckoutProvider options={options}>{children}</CheckoutProvider>;
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}

async function setup() {
    const hook = renderHook(() => useConfirm(), { wrapper });
    fake.resolve();
    await flush();
    return hook;
}

function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

beforeEach(() => {
    fake = createFakeCheckout();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('useConfirm', () => {
    it('succeeded, failed and canceled outcomes are returned and stored', async () => {
        const { result } = await setup();
        for (const status of ['succeeded', 'failed', 'canceled']) {
            const outcome = { status, operationId: `op_${status}` };
            fake.instance.confirm.mockResolvedValueOnce(outcome);
            let returned: unknown;
            await act(async () => {
                returned = await result.current.confirm();
            });
            expect(returned).toBe(outcome);
            expect(result.current.outcome).toBe(outcome);
            expect(result.current.error).toBeNull();
        }
    });

    it('pending (watchdog) is stored as outcome, not as error', async () => {
        const { result } = await setup();
        const outcome = { status: 'pending', operationId: 'op_1' };
        fake.instance.confirm.mockResolvedValueOnce(outcome);
        await act(async () => {
            await result.current.confirm();
        });
        expect(result.current.outcome).toBe(outcome);
        expect(result.current.error).toBeNull();
    });

    it('second confirm while one is running rejects CHECKOUT_BUSY and isConfirming stays true', async () => {
        const { result } = await setup();
        const first = deferred<unknown>();
        const busy = { code: 'CHECKOUT_BUSY', category: 'runtime', message: 'busy', errorId: 'e1' };
        fake.instance.confirm.mockReturnValueOnce(first.promise).mockRejectedValueOnce(busy);
        let firstCall!: Promise<unknown>;
        act(() => {
            firstCall = result.current.confirm();
        });
        expect(result.current.isConfirming).toBe(true);
        let caught: unknown;
        await act(async () => {
            await result.current.confirm().catch((e: unknown) => {
                caught = e;
            });
        });
        expect(caught).toBe(busy);
        expect(result.current.isConfirming).toBe(true);
        const outcome = { status: 'succeeded', operationId: 'op_1' };
        await act(async () => {
            first.resolve(outcome);
            await firstCall;
        });
        expect(result.current.isConfirming).toBe(false);
        expect(result.current.outcome).toBe(outcome);
    });

    it('REQUEST_TIMEOUT rejection keeps paymentStateKnown false in error', async () => {
        const { result } = await setup();
        const err = {
            code: 'REQUEST_TIMEOUT',
            category: 'network',
            message: 't',
            errorId: 'e2',
            paymentStateKnown: false,
        };
        fake.instance.confirm.mockRejectedValueOnce(err);
        let caught: unknown;
        await act(async () => {
            await result.current.confirm().catch((e: unknown) => {
                caught = e;
            });
        });
        expect(caught).toBe(err);
        expect(result.current.error).toBe(err);
        expect(result.current.error?.paymentStateKnown).toBe(false);
        expect(result.current.outcome).toBeNull();
    });

    it('onOperation and resultTimeoutMs are forwarded', async () => {
        const { result } = await setup();
        const onOperation = vi.fn();
        fake.instance.confirm.mockResolvedValueOnce({ status: 'succeeded', operationId: 'o' });
        await act(async () => {
            await result.current.confirm({ onOperation, resultTimeoutMs: 1234 });
        });
        expect(fake.instance.confirm).toHaveBeenCalledWith({ onOperation, resultTimeoutMs: 1234 });
    });

    it('confirm before ready rejects without calling the instance', async () => {
        const { result } = renderHook(() => useConfirm(), { wrapper });
        let caught: any;
        await act(async () => {
            await result.current.confirm().catch((e: unknown) => {
                caught = e;
            });
        });
        expect(caught).toMatchObject({
            code: 'INVALID_OPTIONS',
            category: 'configuration',
            message: 'Checkout is not ready',
        });
        expect(caught.errorId).toMatch(/^err_[a-z0-9]+_[a-z0-9]+$/);
        expect(result.current.error).toBe(caught);
        expect(result.current.isConfirming).toBe(false);
        expect(fake.instance.confirm).not.toHaveBeenCalled();
    });

    it('a new confirm clears the previous outcome and error', async () => {
        const { result } = await setup();
        const err = { code: 'NETWORK_ERROR', category: 'network', message: 'x', errorId: 'e' };
        fake.instance.confirm.mockRejectedValueOnce(err);
        await act(async () => {
            await result.current.confirm().catch(() => undefined);
        });
        expect(result.current.error).toBe(err);
        const next = deferred<unknown>();
        fake.instance.confirm.mockReturnValueOnce(next.promise);
        act(() => {
            void result.current.confirm();
        });
        expect(result.current.error).toBeNull();
        expect(result.current.outcome).toBeNull();
        await act(async () => {
            next.resolve({ status: 'failed', operationId: 'o' });
            await next.promise;
        });
    });

    it('confirm identity is stable across renders', async () => {
        const { result, rerender } = await setup();
        const first = result.current.confirm;
        rerender();
        expect(result.current.confirm).toBe(first);
    });

    it('no state update after unmount', async () => {
        const setters = tracker.setters;
        setters.length = 0;
        tracker.on = true;
        const hook = renderHook(() => useConfirm(), { wrapper });
        tracker.on = false;
        fake.resolve();
        await flush();
        const pending = deferred<unknown>();
        fake.instance.confirm.mockReturnValueOnce(pending.promise);
        const { result, unmount } = hook;
        let call!: Promise<unknown>;
        act(() => {
            call = result.current.confirm();
        });
        unmount();
        const callsBefore = setters.reduce((n, s) => n + s.mock.calls.length, 0);
        const outcome = { status: 'succeeded', operationId: 'o' };
        pending.resolve(outcome);
        await expect(call).resolves.toBe(outcome);
        const callsAfter = setters.reduce((n, s) => n + s.mock.calls.length, 0);
        expect(setters.length).toBeGreaterThan(0);
        expect(callsAfter).toBe(callsBefore);
    });

    it('isConfirming resets after settle', async () => {
        const { result } = await setup();
        fake.instance.confirm.mockResolvedValueOnce({ status: 'succeeded', operationId: 'o' });
        await act(async () => {
            await result.current.confirm();
        });
        expect(result.current.isConfirming).toBe(false);
    });
});

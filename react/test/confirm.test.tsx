import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import { useCheckout } from '../src/hooks/useCheckout';
import { useConfirm } from '../src/hooks/useConfirm';
import { createFakeCheckout } from './support/fakeCheckout';
import type { FakeCheckout } from './support/fakeCheckout';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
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
        expect(result.current.error).toBeNull();
        const outcome = { status: 'succeeded', operationId: 'op_1' };
        await act(async () => {
            first.resolve(outcome);
            await firstCall;
        });
        expect(result.current.isConfirming).toBe(false);
        expect(result.current.outcome).toBe(outcome);
        expect(result.current.error).toBeNull();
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
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        let renders = 0;
        const { result, unmount } = renderHook(
            () => {
                renders += 1;
                return useConfirm();
            },
            { wrapper },
        );
        fake.resolve();
        await flush();
        // Control: a call that settles while mounted does update state.
        const first = { status: 'succeeded', operationId: 'o1' };
        fake.instance.confirm.mockResolvedValueOnce(first);
        const rendersBeforeControl = renders;
        await act(async () => {
            await result.current.confirm();
        });
        expect(result.current.outcome).toBe(first);
        expect(renders).toBeGreaterThan(rendersBeforeControl);

        const pending = deferred<unknown>();
        fake.instance.confirm.mockReturnValueOnce(pending.promise);
        let call!: Promise<unknown>;
        act(() => {
            call = result.current.confirm();
        });
        unmount();
        const rendersAtUnmount = renders;
        const outcome = { status: 'succeeded', operationId: 'o2' };
        pending.resolve(outcome);
        await expect(call).resolves.toBe(outcome);
        expect(renders).toBe(rendersAtUnmount);
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it('confirm issued in an effect of the render that becomes ready sees the instance', async () => {
        const outcome = { status: 'succeeded', operationId: 'o' };
        fake.instance.confirm.mockResolvedValueOnce(outcome);
        const calls: Array<Promise<unknown>> = [];
        renderHook(
            () => {
                const { checkout } = useCheckout();
                const { confirm } = useConfirm();
                useEffect(() => {
                    if (checkout) {
                        calls.push(confirm());
                    }
                }, [checkout, confirm]);
            },
            { wrapper },
        );
        await act(async () => {
            fake.resolve();
            await Promise.resolve();
        });
        expect(calls).toHaveLength(1);
        await expect(calls[0]).resolves.toBe(outcome);
        expect(fake.instance.confirm).toHaveBeenCalledTimes(1);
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

import type { ReactNode } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import { useCheckout } from '../src/hooks/useCheckout';
import { useCheckoutEvent } from '../src/hooks/useCheckoutEvent';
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

beforeEach(() => {
    fake = createFakeCheckout();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('useCheckout', () => {
    it('throws outside the provider with the documented message', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(() => renderHook(() => useCheckout())).toThrow(
            'useCheckout must be used within <CheckoutProvider>',
        );
    });

    it('reflects status transitions', async () => {
        const { result } = renderHook(() => useCheckout(), { wrapper });
        expect(result.current).toEqual({ checkout: null, status: 'loading', error: null });
        fake.resolve();
        await flush();
        expect(result.current.status).toBe('ready');
        expect(result.current.checkout).toBe(fake.instance);
    });

    it('reports status error with the error', async () => {
        const { result } = renderHook(() => useCheckout(), { wrapper });
        const err = { code: 'NETWORK_ERROR', category: 'network', message: 'x', errorId: 'e' };
        fake.reject(err);
        await flush();
        expect(result.current.status).toBe('error');
        expect(result.current.error).toBe(err);
    });
});

describe('useCheckoutEvent', () => {
    it('throws outside the provider with the documented message', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(() => renderHook(() => useCheckoutEvent('error', () => undefined))).toThrow(
            'useCheckoutEvent must be used within <CheckoutProvider>',
        );
    });

    it('receives each instance event', async () => {
        const seen: Record<string, unknown[]> = {};
        const rec = (n: string) => (p: unknown) => {
            (seen[n] ||= []).push(p);
        };
        renderHook(
            () => {
                useCheckoutEvent('paymentResult', rec('paymentResult'));
                useCheckoutEvent('paymentStateChange', rec('paymentStateChange'));
                useCheckoutEvent('error', rec('error'));
                useCheckoutEvent('warning', rec('warning'));
                useCheckoutEvent('expressAvailabilityChange', rec('expressAvailabilityChange'));
            },
            { wrapper },
        );
        fake.resolve();
        await flush();
        for (const n of [
            'paymentResult',
            'paymentStateChange',
            'error',
            'expressAvailabilityChange',
        ]) {
            act(() => fake.emit(n, { n }));
            expect(seen[n]).toEqual([{ n }]);
        }
        act(() => fake.emit('warning', { code: 'W' }));
        expect(seen.warning).toEqual([{ code: 'W' }]);
    });

    it('handler identity changes do not resubscribe (on called once)', async () => {
        const first = vi.fn();
        const second = vi.fn();
        const { rerender } = renderHook(({ h }) => useCheckoutEvent('paymentResult', h), {
            wrapper,
            initialProps: { h: first as (p: unknown) => void },
        });
        fake.resolve();
        await flush();
        const calls = () =>
            fake.instance.on.mock.calls.filter((c) => c[0] === 'paymentResult').length;
        expect(calls()).toBe(1);
        rerender({ h: second });
        expect(calls()).toBe(1);
        act(() => fake.emit('paymentResult', { a: 1 }));
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith({ a: 1 });
    });

    it('unsubscribes on unmount (off called)', async () => {
        const handler = vi.fn();
        const { unmount } = renderHook(() => useCheckoutEvent('error', handler), { wrapper });
        fake.resolve();
        await flush();
        unmount();
        expect(fake.instance.off).toHaveBeenCalledWith('error', expect.any(Function));
        fake.emit('error', {});
        expect(handler).not.toHaveBeenCalled();
    });

    it('subscribes after the instance becomes ready', async () => {
        renderHook(() => useCheckoutEvent('paymentResult', vi.fn()), { wrapper });
        expect(fake.instance.on).not.toHaveBeenCalledWith('paymentResult', expect.anything());
        fake.resolve();
        await flush();
        expect(fake.instance.on).toHaveBeenCalledWith('paymentResult', expect.any(Function));
    });

    it('warning goes through the provider fan-out, not instance.on', async () => {
        const handler = vi.fn();
        render(<Sub handler={handler} />, { wrapper });
        fake.resolve();
        await flush();
        const hookCalls = fake.instance.on.mock.calls.filter((c) => c[0] === 'warning');
        // Only the Provider's own subscription.
        expect(hookCalls).toHaveLength(1);
        act(() => fake.emit('warning', { code: 'W' }));
        expect(handler).toHaveBeenCalledWith({ code: 'W' });
    });
});

function Sub(props: { handler: (w: unknown) => void }) {
    useCheckoutEvent('warning', props.handler);
    return null;
}

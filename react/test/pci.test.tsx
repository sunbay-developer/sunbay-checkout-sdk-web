import { act, cleanup, render } from '@testing-library/react';
import { useCheckout } from '../src/hooks/useCheckout';
import { useConfirm } from '../src/hooks/useConfirm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import { ELEMENT_COMPONENTS } from '../src/elements';
import { createFakeCheckout } from './support/fakeCheckout';
import type { FakeCheckout } from './support/fakeCheckout';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
});

const FORBIDDEN = ['value', 'cardNumber', 'cvc', 'expiry'];

function keysDeep(v: unknown, seen = new Set<unknown>()): string[] {
    if (v === null || typeof v !== 'object' || seen.has(v)) {
        return [];
    }
    seen.add(v);
    return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => [k, ...keysDeep(x, seen)]);
}

let fake: FakeCheckout;

beforeEach(() => {
    fake = createFakeCheckout();
});
afterEach(cleanup);

const forbiddenIn = (v: unknown) => keysDeep(v).filter((k) => FORBIDDEN.includes(k));

describe('PCI guard', () => {
    async function mountAll() {
        const options = { sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const };
        const calls: Record<string, [string, unknown][]> = {};
        const log = (type: string, cb: string) => (arg: unknown) => {
            (calls[type] ??= []).push([cb, arg]);
        };
        const entries = Object.entries(ELEMENT_COMPONENTS) as [string, (typeof ELEMENT_COMPONENTS)[keyof typeof ELEMENT_COMPONENTS]][];
        const view = render(
            <CheckoutProvider options={options}>
                {entries.map(([type, Comp]) => {
                    const extra = type === 'expressCheckout' ? { onAvailabilityChange: log(type, 'onAvailabilityChange') } : {};
                    return (
                        <Comp
                            key={type}
                            options={type === 'address' ? { mode: 'billing' } : {}}
                            onReady={log(type, 'onReady')}
                            onChange={log(type, 'onChange')}
                            onFocus={log(type, 'onFocus')}
                            onBlur={log(type, 'onBlur')}
                            onLoadError={log(type, 'onLoadError')}
                            {...(extra as object)}
                        />
                    );
                })}
            </CheckoutProvider>,
        );
        act(() => fake.resolve());
        await act(async () => {
            await Promise.resolve();
        });
        return { view, entries, calls };
    }

    it('hands callbacks the emitted payloads by identity without adding keys', async () => {
        const { view, entries, calls } = await mountAll();
        expect(fake.instance.elements).toHaveLength(entries.length);

        const wallets = { applePay: true, googlePay: false };
        const loadError = { code: 'LOAD_FAILED', category: 'runtime', message: 'x', errorId: 'e1' };
        for (const el of fake.instance.elements) {
            // Props handed to js elements carry no card data.
            expect(forbiddenIn(el.options)).toEqual([]);

            const payloads = {
                elementReady: { elementType: el.type },
                change: { elementType: el.type, complete: false, empty: true, error: null },
                focus: { elementType: el.type },
                blur: { elementType: el.type },
                loadError: { error: loadError },
            };
            const snapshot = Object.fromEntries(Object.entries(payloads).map(([k, v]) => [k, Object.keys(v)]));
            act(() => {
                for (const [name, payload] of Object.entries(payloads)) {
                    el.emit(name, payload);
                }
                if (el.type === 'expressCheckout') {
                    el.emit('expressAvailabilityChange', { availableWallets: wallets });
                }
            });

            const got = Object.fromEntries((calls[el.type] ?? []).map(([cb, arg]) => [cb, arg]));
            expect(got.onReady).toBe(payloads.elementReady);
            expect(got.onChange).toBe(payloads.change);
            expect(got.onFocus).toBe(payloads.focus);
            expect(got.onBlur).toBe(payloads.blur);
            expect(got.onLoadError).toBe(loadError);
            if (el.type === 'expressCheckout') {
                expect(got.onAvailabilityChange).toBe(wallets);
            } else {
                expect(got.onAvailabilityChange).toBeUndefined();
            }
            // React added nothing to what js emitted.
            expect(Object.keys(payloads.elementReady)).toEqual(snapshot.elementReady);
            expect(Object.keys(payloads.change)).toEqual(snapshot.change);
            expect(Object.keys(payloads.focus)).toEqual(snapshot.focus);
            expect(Object.keys(payloads.blur)).toEqual(snapshot.blur);
            expect(Object.keys(payloads.loadError)).toEqual(snapshot.loadError);
            for (const [, arg] of calls[el.type] ?? []) {
                expect(forbiddenIn(arg)).toEqual([]);
            }
        }
        // Only containers are rendered; the iframe is created by js (faked here).
        expect(view.container.querySelectorAll('input, textarea, select')).toHaveLength(0);
    });

    it('exposes no card data through useCheckout() or useConfirm()', async () => {
        const seen: { checkout?: unknown; confirm?: unknown } = {};
        function Consumer() {
            seen.checkout = useCheckout();
            seen.confirm = useConfirm();
            return null;
        }
        render(
            <CheckoutProvider options={{ sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const }}>
                <Consumer />
            </CheckoutProvider>,
        );
        act(() => fake.resolve());
        await act(async () => {
            await Promise.resolve();
        });
        fake.instance.confirm.mockResolvedValue({ status: 'succeeded', paymentId: 'p1' });
        await act(async () => {
            await (seen.confirm as ReturnType<typeof useConfirm>).confirm();
        });

        const co = seen.checkout as ReturnType<typeof useCheckout>;
        expect(co.status).toBe('ready');
        expect(co.checkout).toBe(fake.instance);
        expect(forbiddenIn(co)).toEqual([]);
        const cf = seen.confirm as ReturnType<typeof useConfirm>;
        expect(cf.outcome).not.toBeNull();
        expect(forbiddenIn(cf)).toEqual([]);
    });

    it('detects forbidden keys (scanner self-check)', () => {
        expect(forbiddenIn({ a: { cvc: 1 } })).toEqual(['cvc']);
    });
});

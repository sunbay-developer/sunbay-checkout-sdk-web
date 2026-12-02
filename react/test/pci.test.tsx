import { act, cleanup, render } from '@testing-library/react';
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

describe('PCI guard', () => {
    it('passes the change payload by identity and exposes no card data or input', async () => {
        const options = { sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const };
        const received: unknown[] = [];
        const payload = { elementType: 'card', complete: false, empty: true, error: null };
        const entries = Object.entries(ELEMENT_COMPONENTS) as [string, (typeof ELEMENT_COMPONENTS)[keyof typeof ELEMENT_COMPONENTS]][];

        const view = render(
            <CheckoutProvider options={options}>
                {entries.map(([type, Comp]) => (
                    <Comp
                        key={type}
                        options={type === 'address' ? { mode: 'billing' } : {}}
                        onChange={(e: unknown) => received.push(e)}
                    />
                ))}
            </CheckoutProvider>,
        );
        act(() => fake.resolve());
        await act(async () => {
            await Promise.resolve();
        });

        expect(fake.instance.elements).toHaveLength(entries.length);
        for (const el of fake.instance.elements) {
            // Props handed to js elements carry no card data.
            expect(keysDeep(el.options).filter((k) => FORBIDDEN.includes(k))).toEqual([]);
            act(() => el.emit('change', payload));
        }

        expect(received).toHaveLength(entries.length);
        for (const r of received) {
            expect(r).toBe(payload);
            expect(keysDeep(r).filter((k) => FORBIDDEN.includes(k))).toEqual([]);
        }
        // Only containers are rendered; the iframe is created by js (faked here).
        expect(view.container.querySelectorAll('input, textarea, select')).toHaveLength(0);
    });
});

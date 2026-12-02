import { act, cleanup, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import { useCheckoutEvent } from '../src/hooks/useCheckoutEvent';
import type { InstanceEventName } from '../src/hooks/useCheckoutEvent';
import { createFakeCheckout } from './support/fakeCheckout';
import * as js from '@sunbay/checkout-sdk-js';
import * as react from '../src';
import { ELEMENT_COMPONENTS } from '../src/elements';
import { UPDATABLE_OPTION_KEYS } from '../src/elements/updatableOptions';
import { ELEMENT_TYPES, INSTANCE_EVENTS } from '../src/internal/parity';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
});

describe('parity with js', () => {
    it('has one component per ElementType', () => {
        expect(Object.keys(ELEMENT_COMPONENTS).sort()).toEqual(Object.keys(ELEMENT_TYPES).sort());
    });

    it('classifies updatable option keys for every ElementType', () => {
        expect(Object.keys(UPDATABLE_OPTION_KEYS).sort()).toEqual(Object.keys(ELEMENT_TYPES).sort());
    });

    it('re-exports ErrorCode and WARNING_CODES identical to js', () => {
        expect(react.ErrorCode).toBe(js.ErrorCode);
        expect(react.WARNING_CODES).toBe(js.WARNING_CODES);
    });

    it('lists known instance events', () => {
        expect(Object.keys(INSTANCE_EVENTS).sort()).toEqual([
            'error',
            'expressAvailabilityChange',
            'paymentResult',
            'paymentStateChange',
            'warning',
        ]);
    });

    it.each(Object.keys(INSTANCE_EVENTS) as InstanceEventName[])('useCheckoutEvent subscribes to %s', async (name) => {
        const fake = createFakeCheckout();
        const spy = vi.fn();
        function Probe() {
            useCheckoutEvent(name, spy);
            return null;
        }
        render(
            <CheckoutProvider options={{ sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const }}>
                <Probe />
            </CheckoutProvider>,
        );
        act(() => fake.resolve());
        await act(async () => {
            await Promise.resolve();
        });
        const payload = { name };
        if (name === 'warning') {
            // Fanned out by the Provider (via instance 'warning'), not subscribed by the hook itself.
            expect(fake.instance.on).toHaveBeenCalledWith('warning', expect.any(Function));
            act(() => fake.emit('warning', payload));
        } else {
            expect(fake.instance.on).toHaveBeenCalledWith(name, expect.any(Function));
            act(() => fake.emit(name, payload));
        }
        expect(spy).toHaveBeenCalledWith(payload);
        cleanup();
    });
});

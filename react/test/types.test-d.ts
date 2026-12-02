import { describe, expectTypeOf, it } from 'vitest';
import type { ComponentProps } from 'react';
import type {
    AddressElementOptions,
    CheckoutError,
    ConfirmOptions,
    PaymentOutcome,
    WarningEvent,
    PaymentStateChangeEvent,
} from '../src';
import { AddressElement, CheckoutProvider, useCheckoutEvent, useConfirm } from '../src';

describe('public types', () => {
    it('CheckoutProvider requires options', () => {
        expectTypeOf<ComponentProps<typeof CheckoutProvider>['options']>().not.toBeAny();
        // @ts-expect-error options is required
        const props: ComponentProps<typeof CheckoutProvider> = {};
        void props;
    });

    it('useConfirm result shape', () => {
        const r = useConfirm();
        expectTypeOf(r.confirm).parameter(0).toEqualTypeOf<ConfirmOptions | undefined>();
        expectTypeOf(r.confirm).returns.resolves.toEqualTypeOf<PaymentOutcome>();
        expectTypeOf(r.isConfirming).toBeBoolean();
        expectTypeOf(r.outcome).toEqualTypeOf<PaymentOutcome | null>();
        expectTypeOf(r.error).toEqualTypeOf<CheckoutError | null>();
    });

    it('AddressElement requires options.mode', () => {
        expectTypeOf<ComponentProps<typeof AddressElement>['options']>().toEqualTypeOf<AddressElementOptions>();
        expectTypeOf<AddressElementOptions>().toHaveProperty('mode');
        // @ts-expect-error mode is required
        const bad: AddressElementOptions = {};
        void bad;
    });

    it('useCheckoutEvent infers the payload from the event name', () => {
        useCheckoutEvent('warning', (w) => expectTypeOf(w).toEqualTypeOf<WarningEvent>());
        useCheckoutEvent('paymentStateChange', (e) => expectTypeOf(e).toEqualTypeOf<PaymentStateChangeEvent>());
        // @ts-expect-error element-level events are not instance events
        useCheckoutEvent('change', () => undefined);
    });
});

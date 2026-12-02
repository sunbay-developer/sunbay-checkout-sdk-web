import { describe, expectTypeOf, it } from 'vitest';
import type { ComponentProps } from 'react';
import type {
    AddressElementOptions,
    CheckoutStatus,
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
        type Props = ComponentProps<typeof CheckoutProvider>;
        expectTypeOf<undefined>().not.toExtend<Props['options']>();
        // Only `options` is missing; `children` alone is not enough.
        // @ts-expect-error options is required
        const props: Props = { children: null };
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
        expectTypeOf<undefined>().not.toExtend<AddressElementOptions['mode']>();
        // The options object is otherwise valid (all optional keys present); only `mode` is missing.
        type WithoutMode = Omit<AddressElementOptions, 'mode'>;
        expectTypeOf<WithoutMode>().not.toEqualTypeOf<AddressElementOptions>();
        // @ts-expect-error mode is required
        const bad: AddressElementOptions = {} as WithoutMode;
        void bad;
        // @ts-expect-error <AddressElement> without options (mode) is rejected
        const noOpts: ComponentProps<typeof AddressElement> = {};
        void noOpts;
    });

    it('useCheckoutEvent infers the payload from the event name', () => {
        useCheckoutEvent('warning', (w) => expectTypeOf(w).toEqualTypeOf<WarningEvent>());
        useCheckoutEvent('paymentStateChange', (e) => expectTypeOf(e).toEqualTypeOf<PaymentStateChangeEvent>());
        // @ts-expect-error element-level events are not instance events
        useCheckoutEvent('change', () => undefined);
    });

    it('CheckoutStatus has no unreachable members', () => {
        expectTypeOf<CheckoutStatus>().toEqualTypeOf<'loading' | 'ready' | 'error'>();
    });
});

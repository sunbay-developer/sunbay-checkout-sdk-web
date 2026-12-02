/**
 * @sunbay/checkout-sdk-react public entry.
 */

/**
 * Package version. Injected at build time by tsup's `define` from `package.json` as
 * `__SDK_VERSION__` (see tsup.config.ts). Environments without a build (e.g. vitest running
 * src directly) fall back to `'0.0.0'`.
 */
declare const __SDK_VERSION__: string;
export const version: string =
    typeof __SDK_VERSION__ !== 'undefined' ? __SDK_VERSION__ : '0.0.0';

export { CheckoutProvider } from './CheckoutProvider';
export type { CheckoutProviderProps, CheckoutProviderOptions } from './CheckoutProvider';
export type { CheckoutStatus } from './context';
export { useCheckout } from './hooks/useCheckout';
export type { UseCheckoutResult } from './hooks/useCheckout';
export { useCheckoutEvent } from './hooks/useCheckoutEvent';
export type { InstanceEventName } from './hooks/useCheckoutEvent';
export {
    CardElement,
    CardNumberElement,
    CardExpiryElement,
    CardCvcElement,
    AddressElement,
    ExpressCheckoutElement,
} from './elements';
export type {
    CardElementProps,
    CardNumberElementProps,
    CardExpiryElementProps,
    CardCvcElementProps,
    AddressElementProps,
    ExpressCheckoutElementProps,
} from './elements';
export type { ElementProps } from './elements/createElementComponent';
export { useConfirm } from './hooks/useConfirm';
export type { UseConfirmResult } from './hooks/useConfirm';

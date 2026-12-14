import type { ElementType } from '@sunbay/checkout-sdk-js';

/**
 * Option keys that can change at runtime through `element.update(patch)`. A change to any other
 * key destroys the Element and creates a new one, which is always correct and fails safe.
 *
 * Evidence (paths relative to the hosted checkout repository, `src/sdk-runtime/`):
 * - `Orchestrator.ts` `handleUpdateElement` accepts `updateElement` only for `expressCheckout`;
 *   every other type is rejected with `UNSUPPORTED_CAPABILITY`.
 * - For `expressCheckout` the runtime merges the patch onto the current options and re-renders
 *   the buttons. `element/sanitizeExpressOptions.ts` keeps only `paymentMethods`
 *   (applePay / googlePay: boolean or { buttonTheme, buttonType }), `layout` ({ maxColumns }) and
 *   `buttonHeight`. Other keys (including `appearance`) are dropped with an
 *   `EXPRESS_OPTION_IGNORED` warning, so they never take effect through `update`.
 */
export const UPDATABLE_OPTION_KEYS: Record<ElementType, readonly string[]> = {
    card: [],
    cardNumber: [],
    cardExpiry: [],
    cardCvc: [],
    address: [],
    expressCheckout: ['paymentMethods', 'layout', 'buttonHeight'],
};

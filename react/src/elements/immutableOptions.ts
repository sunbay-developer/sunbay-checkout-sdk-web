import type { ElementType } from '@sunbay/checkout-sdk-js';

/**
 * Option keys that cannot change at runtime: when one changes, the React component destroys the
 * Element and creates a new one. Every other key is sent through `element.update(patch)`.
 *
 * Evidence (paths relative to the repository root). Where the docs do not state that a key can
 * change at runtime, it is listed here (recreate is always correct, `update` might be rejected
 * wholesale by the hosted side, js/docs/api/api.md "update(patch)"):
 *
 * - card.cardOnFile: js/docs/api/api.md "CardOnFileOptions": "options are fixed at creation ...
 *   recreate it to change them".
 * - card.showBillingAddress / showShippingAddress: no statement about runtime updates, treated
 *   as immutable.
 * - card.showPostalCode: not listed. js/test/element.test.ts ("CheckoutElement.update") sends it
 *   through `update`; no doc forbids it.
 * - address.mode, address.style: js/docs/api/api.md "AddressElementOptions": "immutable after
 *   creation" and "style cannot be changed with update()".
 * - expressCheckout.buttonHeight and the wallet buttonTheme / buttonType (inside
 *   `paymentMethods`): js/src/Element.ts `onDestroy` doc, "switching expressCheckout's
 *   buttonType/buttonHeight requires recreating the iframe".
 * - expressCheckout.paymentMethods (whole key) and layout: no statement about runtime updates,
 *   treated as immutable.
 * - appearance (per Element): api.md only documents live appearance changes through
 *   `updateCheckout`, not per Element; treated as immutable.
 */
export const IMMUTABLE_OPTION_KEYS: Record<ElementType, readonly string[]> = {
    card: ['cardOnFile', 'showBillingAddress', 'showShippingAddress', 'appearance'],
    cardNumber: ['appearance'],
    cardExpiry: ['appearance'],
    cardCvc: ['appearance'],
    address: ['mode', 'style', 'appearance'],
    expressCheckout: ['paymentMethods', 'layout', 'buttonHeight', 'appearance'],
};

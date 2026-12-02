import { describe, expect, it } from 'vitest';

describe('public export surface', () => {
    it('exposes exactly the documented runtime exports', async () => {
        const mod = await import('../src');
        expect(Object.keys(mod).sort()).toEqual([
            'AddressElement',
            'CardCvcElement',
            'CardElement',
            'CardExpiryElement',
            'CardNumberElement',
            'CheckoutProvider',
            'ErrorCode',
            'ExpressCheckoutElement',
            'WARNING_CODES',
            'useCheckout',
            'useCheckoutEvent',
            'useConfirm',
            'version',
        ]);
    });

    it('does not leak js factories or classes', async () => {
        const mod = (await import('../src')) as Record<string, unknown>;
        for (const name of ['createCheckout', 'CheckoutInstance', 'CheckoutElement', 'ELEMENT_COMPONENTS']) {
            expect(mod[name]).toBeUndefined();
        }
    });
});

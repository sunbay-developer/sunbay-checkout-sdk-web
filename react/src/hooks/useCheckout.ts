import { useContext } from 'react';
import type { CheckoutError, CheckoutInstance } from '@sunbay/checkout-sdk-js';
import { CheckoutContext } from '../context';
import type { CheckoutStatus } from '../context';

export interface UseCheckoutResult {
    /** `null` until the checkout instance is ready. */
    checkout: CheckoutInstance | null;
    status: CheckoutStatus;
    error: CheckoutError | null;
}

/** Reads the checkout instance and its lifecycle status from the nearest `CheckoutProvider`. */
export function useCheckout(): UseCheckoutResult {
    const ctx = useContext(CheckoutContext);
    if (!ctx) {
        throw new Error('useCheckout must be used within <CheckoutProvider>');
    }
    return { checkout: ctx.checkout, status: ctx.status, error: ctx.error };
}

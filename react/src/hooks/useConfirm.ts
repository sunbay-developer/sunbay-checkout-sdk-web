import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckoutError, ConfirmOptions, PaymentOutcome } from '@sunbay/checkout-sdk-js';
import { useCheckout } from './useCheckout';

export interface UseConfirmResult {
    /** Resolves with a terminal or `pending` outcome; rejects with the js `CheckoutError`. */
    confirm: (opts?: ConfirmOptions) => Promise<PaymentOutcome>;
    /** True while a call started by this hook is running. */
    isConfirming: boolean;
    /** Outcome of the latest call (including `pending`), `null` otherwise. */
    outcome: PaymentOutcome | null;
    /** Error of the latest call, `null` otherwise. */
    error: CheckoutError | null;
}

function notReadyError(): CheckoutError {
    const rand = Math.random().toString(36).slice(2, 10) || '0';
    return {
        code: 'INVALID_OPTIONS',
        category: 'configuration',
        message: 'Checkout is not ready',
        errorId: `err_${Date.now().toString(36)}_${rand}`,
    } as CheckoutError;
}

/** Confirms the payment on the current checkout and tracks its progress, outcome and error. */
export function useConfirm(): UseConfirmResult {
    const { checkout } = useCheckout();
    const checkoutRef = useRef(checkout);
    useEffect(() => {
        checkoutRef.current = checkout;
    }, [checkout]);

    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    // Id of the call that currently owns `isConfirming`; a rejected duplicate must not clear it.
    const activeCall = useRef(0);
    const nextCall = useRef(0);

    const [isConfirming, setIsConfirming] = useState(false);
    const [outcome, setOutcome] = useState<PaymentOutcome | null>(null);
    const [error, setError] = useState<CheckoutError | null>(null);

    const confirm = useCallback((opts?: ConfirmOptions): Promise<PaymentOutcome> => {
        const instance = checkoutRef.current;
        // Only a call that starts while none is in flight owns the hook state; a busy duplicate
        // still gets its rejection but never writes `outcome` or `error`.
        const owner = activeCall.current === 0;
        if (owner && mounted.current) {
            setOutcome(null);
            setError(null);
        }
        if (!instance) {
            const err = notReadyError();
            if (owner && mounted.current) {
                setError(err);
            }
            return Promise.reject(err);
        }
        const id = ++nextCall.current;
        let promise: Promise<PaymentOutcome>;
        try {
            promise = instance.confirm(opts);
        } catch (e) {
            promise = Promise.reject(e);
        }
        if (owner) {
            activeCall.current = id;
            if (mounted.current) {
                setIsConfirming(true);
            }
        }
        const finish = () => {
            if (owner && activeCall.current === id) {
                activeCall.current = 0;
                if (mounted.current) {
                    setIsConfirming(false);
                }
            }
        };
        return promise.then(
            (result) => {
                finish();
                if (owner && mounted.current) {
                    setOutcome(result);
                }
                return result;
            },
            (err: CheckoutError) => {
                finish();
                if (owner && mounted.current) {
                    setError(err);
                }
                throw err;
            },
        );
    }, []);

    return { confirm, isConfirming, outcome, error };
}

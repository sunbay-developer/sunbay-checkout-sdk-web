import { createContext } from 'react';
import type { CheckoutError, CheckoutInstance, WarningEvent } from '@sunbay/checkout-sdk-js';

/** Lifecycle status of the checkout instance owned by `CheckoutProvider`. */
export type CheckoutStatus = 'loading' | 'ready' | 'error' | 'destroyed';

/** Value shared by `CheckoutProvider` with hooks and Element components (internal). */
export interface CheckoutContextValue {
    checkout: CheckoutInstance | null;
    status: CheckoutStatus;
    error: CheckoutError | null;
    /**
     * Subscribe to checkout warnings. Warnings buffered before the subscription are replayed to
     * the subscriber once, then live warnings are delivered. Returns an unsubscribe function.
     */
    subscribeWarning(handler: (w: WarningEvent) => void): () => void;
}

/** Internal context. `null` means no `CheckoutProvider` above. */
export const CheckoutContext = createContext<CheckoutContextValue | null>(null);

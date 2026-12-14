import { useContext, useEffect, useRef } from 'react';
import type { EventName, EventPayloadMap } from '@sunbay/checkout-sdk-js';
import { CheckoutContext } from '../context';

/** Events emitted at checkout instance level. */
export type InstanceEventName = Extract<
    EventName,
    'paymentResult' | 'paymentStateChange' | 'error' | 'warning' | 'expressAvailabilityChange'
>;

/**
 * Subscribes to an instance-level event. The latest handler is always called; changing the
 * handler does not resubscribe.
 */
export function useCheckoutEvent<E extends InstanceEventName>(
    name: E,
    handler: (payload: EventPayloadMap[E]) => void,
): void {
    const ctx = useContext(CheckoutContext);
    if (!ctx) {
        throw new Error('useCheckoutEvent must be used within <CheckoutProvider>');
    }
    const { checkout, subscribeWarning } = ctx;

    const handlerRef = useRef(handler);
    useEffect(() => {
        handlerRef.current = handler;
    });

    useEffect(() => {
        if (name === 'warning') {
            // Warnings are fanned out by the Provider (with replay), not via instance.on.
            return subscribeWarning((w) => (handlerRef.current as (p: unknown) => void)(w));
        }
        if (!checkout) {
            return undefined;
        }
        const listener = (payload: EventPayloadMap[E]) => handlerRef.current(payload);
        checkout.on(name, listener);
        return () => {
            checkout.off(name, listener);
        };
    }, [checkout, name, subscribeWarning]);
}

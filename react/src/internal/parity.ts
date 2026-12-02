import type { ElementType, EventName } from '@sunbay/checkout-sdk-js';
import type { InstanceEventName } from '../hooks/useCheckoutEvent';

/**
 * Compile-time and test-time parity with `@sunbay/checkout-sdk-js` (internal; not exported from
 * the package entry). Each record is exhaustive: adding a member to the js union without updating
 * it fails `tsc`.
 */
export const ELEMENT_TYPES: Record<ElementType, true> = {
    card: true,
    cardNumber: true,
    cardExpiry: true,
    cardCvc: true,
    address: true,
    expressCheckout: true,
};

export const INSTANCE_EVENTS: Record<InstanceEventName, true> = {
    paymentResult: true,
    paymentStateChange: true,
    error: true,
    warning: true,
    expressAvailabilityChange: true,
};

/** Events emitted by individual Elements (bound by the Element components as `on*` props). */
type ElementEventName = 'elementReady' | 'ready' | 'change' | 'focus' | 'blur' | 'loadError';

/** Fails `tsc` when js adds an `EventName` that react classified as neither instance nor element. */
type Unclassified = Exclude<EventName, InstanceEventName | ElementEventName>;
export const ALL_EVENTS_CLASSIFIED: [Unclassified] extends [never] ? true : never = true;

/** Fails `tsc` when a react-side member no longer exists in js `EventName` (stale entry). */
type Stale = Exclude<InstanceEventName | ElementEventName, EventName>;
export const NO_STALE_EVENTS: [Stale] extends [never] ? true : never = true;

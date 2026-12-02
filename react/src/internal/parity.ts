import type { CreateCheckoutOptions, ElementType, EventName } from '@sunbay/checkout-sdk-js';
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

/** How the Provider treats each `createCheckout` option. */
export type CreateOptionKind = 'identity' | 'updatable' | 'creationOnly' | 'internal';

/**
 * Classification of every js `CreateCheckoutOptions` key. It is exhaustive: a new js option
 * fails `tsc` until it is classified here, and the Provider derives its identity and update key
 * lists from this table.
 *
 * - `identity`: a change creates a new checkout (the Provider recreates the instance).
 * - `updatable`: a change is sent through `updateCheckout`.
 * - `creationOnly`: read once at creation; later changes have no effect.
 * - `internal`: not part of the Provider's options.
 */
export const CREATE_OPTION_KINDS = {
    sessionId: 'identity',
    checkoutClientSecret: 'identity',
    customerAccessSecret: 'identity',
    env: 'identity',
    hostOrigin: 'identity',
    locale: 'updatable',
    appearance: 'updatable',
    billingAddress: 'updatable',
    shippingAddress: 'updatable',
    paymentMethods: 'creationOnly',
    signal: 'internal',
    __transportFactory: 'internal',
} as const satisfies Record<keyof CreateCheckoutOptions, CreateOptionKind>;

type KeysOfKind<K extends CreateOptionKind> = {
    [P in keyof typeof CREATE_OPTION_KINDS]: (typeof CREATE_OPTION_KINDS)[P] extends K ? P : never;
}[keyof typeof CREATE_OPTION_KINDS];

export type IdentityKey = KeysOfKind<'identity'>;
export type UpdatableKey = KeysOfKind<'updatable'>;

function keysOfKind<K extends CreateOptionKind>(kind: K): Array<KeysOfKind<K>> {
    return (Object.keys(CREATE_OPTION_KINDS) as Array<keyof typeof CREATE_OPTION_KINDS>).filter(
        (k) => CREATE_OPTION_KINDS[k] === kind,
    ) as Array<KeysOfKind<K>>;
}

export const IDENTITY_KEYS: readonly IdentityKey[] = keysOfKind('identity');
export const UPDATABLE_KEYS: readonly UpdatableKey[] = keysOfKind('updatable');

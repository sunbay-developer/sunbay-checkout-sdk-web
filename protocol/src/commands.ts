/**
 * Command contract (merchant SDK → main, spec 5.2 table, source of truth).
 *
 * The request/response types for each command are defined here; only JSON-serializable data is sent
 * across the channel.
 */

import type {
    Appearance,
    AddressInfo,
    ElementOptions,
    ElementType,
    PaymentMethodFilter,
    PublicSessionView,
    SessionStatus,
    TxnStatus,
} from './types';
import type { WarningEvent } from './events';

/** All command names (spec 5.2). */
export type CommandName =
    | 'initialize'
    | 'createElement'
    | 'updateElement'
    | 'destroyElement'
    | 'focus'
    | 'blur'
    | 'clear'
    | 'updateCheckout'
    | 'getSession'
    | 'refresh'
    | 'getPaymentStatus'
    | 'confirm'
    | 'destroy'
    | 'applePayMerchantValidated';

/** Set of known command names (for callers to validate whether request.name is supported). */
export const COMMAND_NAMES: readonly CommandName[] = [
    'initialize',
    'createElement',
    'updateElement',
    'destroyElement',
    'focus',
    'blur',
    'clear',
    'updateCheckout',
    'getSession',
    'refresh',
    'getPaymentStatus',
    'confirm',
    'destroy',
    'applePayMerchantValidated',
];

/** Determine whether a string is a known command name. */
export function isCommandName(name: string): name is CommandName {
    return (COMMAND_NAMES as readonly string[]).includes(name);
}

// --- initialize ---
export interface InitializeReq {
    sessionId: string;
    locale?: string;
    appearance?: Appearance;
    paymentMethods?: PaymentMethodFilter;
    /** Host-collected billing address; when complete, wallets do not ask for it again. */
    billingAddress?: AddressInfo;
    /** Host-collected shipping address; when complete, wallets do not ask for it again. */
    shippingAddress?: AddressInfo;
    /**
     * Sensitive per-session secret (optional at the protocol level; the JS SDK enforces it).
     * Returned by the merchant backend's
     * `create-session` call when `sessionType` is `embedded`. Never log it or put it in a URL.
     */
    checkoutClientSecret?: string;
    /**
     * Customer grant credential for card on file (saved cards), issued by the merchant backend
     * for an authenticated end user. Optional. Held in runtime memory only and set once at
     * initialization. Never log it or put it in a URL.
     */
    customerAccessSecret?: string;
}
export interface InitializeResp {
    capabilities: string[];
    session: PublicSessionView;
    /**
     * Non-fatal warnings produced while handling `initialize` (e.g. unknown `paymentMethods`
     * filter identifiers). Events emitted during `initialize` cannot reach listeners (the instance
     * does not exist yet), so they are carried here and replayed by the SDK to the first
     * `warning` listener.
     */
    warnings?: WarningEvent[];
}

// --- createElement ---
export interface CreateElementReq {
    elementId: string;
    type: ElementType;
    options?: ElementOptions;
}
export interface CreateElementResp {
    elementId: string;
    registered: true;
}

// --- updateElement ---
export interface UpdateElementReq {
    elementId: string;
    patch: Partial<ElementOptions>;
}
export interface UpdateElementResp {
    elementId: string;
    options: ElementOptions;
}

// --- destroyElement ---
export interface DestroyElementReq {
    elementId: string;
}
export interface DestroyElementResp {
    elementId: string;
    released: true;
}

// --- focus / blur / clear (input-type Elements only) ---
export interface ElementActionReq {
    elementId: string;
}
export interface ElementActionResp {
    elementId: string;
    done: true;
}

// --- updateCheckout (does not change session/amount) ---
export interface UpdateCheckoutReq {
    locale?: string;
    appearance?: Appearance;
    /** Replace the host-provided billing address (send `{}` to clear; `undefined` leaves it unchanged). */
    billingAddress?: AddressInfo;
    /** Replace the host-provided shipping address. */
    shippingAddress?: AddressInfo;
}
export interface UpdateCheckoutResp {
    updated: true;
}

// --- getSession / refresh ---
export type GetSessionReq = Record<string, never>;
export type GetSessionResp = PublicSessionView;

// --- getPaymentStatus (returns TxnStatus verbatim, no translation) ---
export type GetPaymentStatusReq = Record<string, never>;
export interface GetPaymentStatusResp {
    /**
     * Latest transaction status. May be absent when the session is `EXPIRED` and the backend
     * has no transaction to report.
     */
    txnStatus?: TxnStatus;
    /** Status of the session itself. Absent on backends that do not report it. */
    sessionStatus?: SessionStatus;
    txnId?: string;
}

// --- confirm (only indicates that execution has started) ---
export interface ConfirmReq {
    operationId: string;
    billingAddress?: AddressInfo;
    shippingAddress?: AddressInfo;
    customerName?: string;
    email?: string;
    returnUrl?: string;
}
export interface ConfirmResp {
    accepted: true;
}

// --- destroy ---
export type DestroyReq = Record<string, never>;
export interface DestroyResp {
    released: true;
}

/** Command name → request payload mapping. */
export interface CommandRequestMap {
    initialize: InitializeReq;
    createElement: CreateElementReq;
    updateElement: UpdateElementReq;
    destroyElement: DestroyElementReq;
    focus: ElementActionReq;
    blur: ElementActionReq;
    clear: ElementActionReq;
    updateCheckout: UpdateCheckoutReq;
    getSession: GetSessionReq;
    refresh: GetSessionReq;
    getPaymentStatus: GetPaymentStatusReq;
    confirm: ConfirmReq;
    destroy: DestroyReq;
    applePayMerchantValidated: ApplePayMerchantValidatedReq;
}

// --- applePayMerchantValidated ---
/** Merchant's answer to an `applePayMerchantValidate` event. Exactly one of `session` / `error`. */
export interface ApplePayMerchantValidatedReq {
    validationId: string;
    /** Apple merchant session object returned by the merchant's server. */
    session?: Record<string, unknown>;
    error?: { message: string };
}
export interface ApplePayMerchantValidatedResp {
    accepted: true;
}

/** Command name → success response payload mapping. */
export interface CommandResponseMap {
    initialize: InitializeResp;
    createElement: CreateElementResp;
    updateElement: UpdateElementResp;
    destroyElement: DestroyElementResp;
    focus: ElementActionResp;
    blur: ElementActionResp;
    clear: ElementActionResp;
    updateCheckout: UpdateCheckoutResp;
    getSession: GetSessionResp;
    refresh: GetSessionResp;
    getPaymentStatus: GetPaymentStatusResp;
    confirm: ConfirmResp;
    destroy: DestroyResp;
    applePayMerchantValidated: ApplePayMerchantValidatedResp;
}

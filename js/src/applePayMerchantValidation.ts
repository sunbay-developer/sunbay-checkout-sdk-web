/**
 * Apple Pay merchant validation by the merchant (CHECKOUT-T0677).
 *
 * The merchant passes `paymentMethods.applePay.onMerchantValidation` to an `expressCheckout`
 * Element. Functions cannot cross postMessage, so the callback stays in this SDK and only the
 * serializable flag `merchantValidation: 'merchant'` is sent to the hosted runtime. When Apple asks
 * for validation, hosted sends the internal `applePayMerchantValidate` event; the SDK runs the
 * callback and answers with the `applePayMerchantValidated` command.
 */

import {
    ErrorCode,
    type ApplePayOptions,
    type CheckoutError,
    type ExpressCheckoutElementOptions,
    type GooglePayOptions,
} from '@sunbay/checkout-sdk-protocol';

/** Largest accepted merchant session, measured as UTF-8 bytes of its JSON text. */
export const MAX_MERCHANT_SESSION_BYTES = 65536;

/** Longest error message forwarded to the runtime. */
const MAX_ERROR_MESSAGE_LENGTH = 200;

/**
 * Validates the merchant with Apple. Receives Apple's `validationUrl`, must resolve with the Apple
 * merchant session object returned by the merchant's own server. The merchant server must check
 * that `validationUrl` points to an Apple host before calling it.
 */
export type MerchantValidationHandler = (args: {
    validationUrl: string;
}) => Promise<{ session: Record<string, unknown> }>;

/** Apple Pay options as accepted from the merchant (adds the callback, hides the wire flag). */
export interface ApplePayCallbackOptions extends Omit<ApplePayOptions, 'merchantValidation'> {
    /** Validate the merchant with the merchant's own certificate. Creation-only. */
    onMerchantValidation?: MerchantValidationHandler;
}

/** `expressCheckout` options as accepted from the merchant. */
export interface ExpressCheckoutCallbackOptions extends Omit<ExpressCheckoutElementOptions, 'paymentMethods'> {
    paymentMethods?: {
        applePay?: boolean | ApplePayCallbackOptions;
        googlePay?: boolean | GooglePayOptions;
    };
}

/** Result of {@link runMerchantValidation}; never throws. */
export type MerchantValidationOutcome =
    | { session: Record<string, unknown> }
    | { error: { message: string } };

function makeError(message: string): CheckoutError {
    return {
        code: ErrorCode.INVALID_OPTIONS,
        message,
        category: 'configuration',
        errorId: `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`,
    };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
}

/**
 * Split the merchant's `expressCheckout` options into what goes on the wire and the callback.
 * The input is never mutated. With the callback present, `applePay` becomes
 * `{ ...rest, merchantValidation: 'merchant' }`.
 */
export function splitApplePayCallback(options: ExpressCheckoutCallbackOptions): {
    wire: ExpressCheckoutElementOptions;
    handler: MerchantValidationHandler | undefined;
} {
    const applePay = options.paymentMethods?.applePay;
    if (typeof applePay !== 'object' || applePay === null || !('onMerchantValidation' in applePay)) {
        return { wire: options as ExpressCheckoutElementOptions, handler: undefined };
    }
    const { onMerchantValidation, ...rest } = applePay;
    const wire: ExpressCheckoutElementOptions = {
        ...options,
        paymentMethods: {
            ...options.paymentMethods,
            applePay:
                typeof onMerchantValidation === 'function'
                    ? { ...rest, merchantValidation: 'merchant' }
                    : { ...rest },
        },
    };
    return {
        wire,
        handler: typeof onMerchantValidation === 'function' ? onMerchantValidation : undefined,
    };
}

/**
 * Run the merchant callback and check its result. Never throws: a rejection, a synchronous throw,
 * a non-plain-object `session`, or a session over {@link MAX_MERCHANT_SESSION_BYTES} all become
 * `{ error }`. Neither the session nor the URL is logged.
 */
export async function runMerchantValidation(
    handler: MerchantValidationHandler,
    validationUrl: string
): Promise<MerchantValidationOutcome> {
    let session: unknown;
    try {
        const result = await handler({ validationUrl });
        // Read inside the try: a getter or Proxy on the result may throw.
        session = (result as { session?: unknown } | null | undefined)?.session;
    } catch (err) {
        const raw = err instanceof Error ? err.message : '';
        const message = (raw || 'Merchant validation failed').slice(0, MAX_ERROR_MESSAGE_LENGTH);
        return { error: { message } };
    }
    if (!isPlainObject(session)) {
        return { error: { message: 'Merchant validation returned no session object' } };
    }
    let json: string;
    try {
        json = JSON.stringify(session);
    } catch {
        return { error: { message: 'Merchant session is not JSON-serializable' } };
    }
    if (new TextEncoder().encode(json).length > MAX_MERCHANT_SESSION_BYTES) {
        return { error: { message: 'Merchant session is too large' } };
    }
    return { session };
}

/**
 * Reject an `update()` patch that tries to change the creation-only callback or its wire flag.
 * @throws CheckoutError with code INVALID_OPTIONS
 */
export function assertNoMerchantValidationPatch(patch: unknown): void {
    const applePay = (patch as { paymentMethods?: { applePay?: unknown } } | null | undefined)?.paymentMethods
        ?.applePay;
    if (
        typeof applePay === 'object' &&
        applePay !== null &&
        ('onMerchantValidation' in applePay || 'merchantValidation' in applePay)
    ) {
        throw makeError('applePay.onMerchantValidation can only be set when the Element is created');
    }
}

/**
 * `paymentMethods.applePay.onMerchantValidation` handling for the Express Element.
 *
 * The callback is creation-only in the JS SDK, but React re-renders pass a new function identity
 * on every render. To keep the Element stable the component hands the SDK one stable wrapper that
 * always calls the latest callback, and removes the callback from the option diff and from update
 * patches. Adding or removing the callback is a recreate key.
 */
import type { MerchantValidationHandler } from '@sunbay/checkout-sdk-js';

type Options = Record<string, unknown>;

function applePayOf(options: Options | undefined): Record<string, unknown> | undefined {
    const applePay = (options?.paymentMethods as { applePay?: unknown } | undefined)?.applePay;
    return typeof applePay === 'object' && applePay !== null ? (applePay as Record<string, unknown>) : undefined;
}

/** The merchant's callback in `options`, if any. */
export function getMerchantValidation(options: Options | undefined): MerchantValidationHandler | undefined {
    const fn = applePayOf(options)?.onMerchantValidation;
    return typeof fn === 'function' ? (fn as MerchantValidationHandler) : undefined;
}

/** The merchant's Apple Merchant ID in `options`, if any. */
export function getMerchantIdentifier(options: Options | undefined): string | undefined {
    const id = applePayOf(options)?.merchantIdentifier;
    return typeof id === 'string' ? id : undefined;
}

function replaceCallback(
    options: Options | undefined,
    fn: MerchantValidationHandler | undefined,
    dropIdentifier: boolean,
): Options | undefined {
    const applePay = applePayOf(options);
    if (!options || !applePay || !('onMerchantValidation' in applePay)) {
        return options;
    }
    const { onMerchantValidation: _omit, merchantIdentifier, ...rest } = applePay;
    void _omit;
    return {
        ...options,
        paymentMethods: {
            ...(options.paymentMethods as Options),
            applePay: {
                ...rest,
                ...(!dropIdentifier && merchantIdentifier !== undefined ? { merchantIdentifier } : {}),
                ...(fn ? { onMerchantValidation: fn } : {}),
            },
        },
    };
}

/** `options` without the callback and identifier (for diffing and update patches). */
export function stripMerchantValidation(options: Options | undefined): Options | undefined {
    return replaceCallback(options, undefined, true);
}

/** `options` with the callback replaced by a stable wrapper that reads the latest one from `latest()`. */
export function withStableMerchantValidation(
    options: Options | undefined,
    latest: () => MerchantValidationHandler | undefined,
): Options | undefined {
    if (!getMerchantValidation(options)) {
        return options;
    }
    const wrapper: MerchantValidationHandler = (args) => {
        const fn = latest();
        return fn ? fn(args) : Promise.reject(new Error('onMerchantValidation was removed'));
    };
    return replaceCallback(options, wrapper, false);
}

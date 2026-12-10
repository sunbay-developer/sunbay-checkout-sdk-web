/**
 * Capability strings advertised by the hosted runtime in `initialize` / the hello handshake.
 */

/** The runtime can ask the SDK to validate the Apple Pay merchant (merchant-held certificate). */
export const APPLE_PAY_MERCHANT_VALIDATION_CAPABILITY = 'applePayMerchantValidation' as const;

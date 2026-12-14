# Changelog

All notable changes to `@sunbay/checkout-sdk-js` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The SDK and
`@sunbay/checkout-sdk-protocol` share the same version number.

## [1.0.1] - 2026-12-14

Documentation release. No runtime or API changes. Version 1.0.0 is deprecated; upgrade to 1.0.1.

### Changed

- Documentation and examples now use `sessionType: 'element'` (Checkout Elements) when creating the session on your
  server. The create-session API no longer accepts `embedded`.

## [1.0.0] - 2026-12-11

First stable release. Versions before 1.0.0 were pre-release builds and are deprecated; upgrade to 1.0.0.

### Added

- `createCheckout` entry with the `CheckoutInstance` / `CheckoutElement` handles, `env` (`test` / `prod`),
  `hostOrigin`, `locale`, `appearance`, `paymentMethods` filter, billing and shipping addresses, and an
  `AbortSignal` (`signal`) that cancels creation with `CANCELLED`.
- Elements: `card`, `cardNumber`, `cardExpiry`, `cardCvc`, `address` and `expressCheckout` (Google Pay and Apple Pay
  buttons, one per checkout). Card data stays inside SUNBAY-hosted iframes.
- `confirm()` that resolves on a terminal outcome and reports `pending` through a watchdog; payment events, structured
  errors (`ErrorCode`) and non-fatal `warning` events.
- Card on file (saved cards) with `customerAccessSecret`.
- Apple Pay for merchants that hold their own Apple certificate: `paymentMethods.applePay.onMerchantValidation` and
  `paymentMethods.applePay.merchantIdentifier` for the `expressCheckout` Element. They are a pair (set both or
  neither) and are creation-only. The merchant server validates the Apple Pay merchant and the runtime sends the
  merchant's own Apple Merchant ID with the payment. A runtime without the `applePayMerchantValidation` capability
  makes `create()` throw `UNSUPPORTED_CAPABILITY`.

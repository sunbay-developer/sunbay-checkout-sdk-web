# Changelog

All notable changes to `@sunbay/checkout-sdk-react` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This package, `@sunbay/checkout-sdk-js`
and `@sunbay/checkout-sdk-protocol` share the same version number (lockstep).

## [1.0.1] - 2026-12-14

Documentation release. No runtime or API changes. Version 1.0.0 is deprecated; upgrade to 1.0.1.

### Changed

- Documentation and examples now use `sessionType: 'element'` (Checkout Elements) when creating the session on your
  server. The create-session API no longer accepts `embedded`.

## [1.0.0] - 2026-12-11

First stable release. Versions before 1.0.0 were pre-release builds and are deprecated; upgrade to 1.0.0.

### Added

- `CheckoutProvider`: creates the checkout from `options`, recreates it when identity fields change,
  applies `locale`, `appearance`, `billingAddress` and `shippingAddress` changes through
  `updateCheckout`, cancels in-flight creation on unmount (Strict Mode safe), and reports creation
  failures and warnings through `onError` and `onWarning`.
- Hooks: `useCheckout`, `useCheckoutEvent` and `useConfirm` (`pending` is reported as an outcome).
- Element components: `CardElement`, `CardNumberElement`, `CardExpiryElement`, `CardCvcElement`,
  `AddressElement` and `ExpressCheckoutElement`, with `ref` access to the `CheckoutElement`, event
  props and live option updates for `ExpressCheckoutElement`.
- `ExpressCheckoutElement` accepts `paymentMethods.applePay.onMerchantValidation` and
  `paymentMethods.applePay.merchantIdentifier` (a pair) for merchants that hold their own Apple certificate. The
  callback is kept stable across renders and excluded from option diffs; adding or removing either, or changing the
  identifier, recreates the Element, and neither is sent through `update`.
- Re-exports of `ErrorCode`, `WARNING_CODES` and the public types of `@sunbay/checkout-sdk-js`.
- ESM and CJS builds with type declarations. Supports React `>=16.9.0 <20.0.0`.

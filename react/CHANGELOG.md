# Changelog

All notable changes to `@sunbay/checkout-sdk-react` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This package, `@sunbay/checkout-sdk-js`
and `@sunbay/checkout-sdk-protocol` share the same version number (lockstep).

## [Unreleased]

### Added

- `ExpressCheckoutElement` `paymentMethods.applePay.merchantIdentifier` (paired with `onMerchantValidation`); a change
  recreates the Element and it is never sent through `update`.
- `ExpressCheckoutElement` accepts `paymentMethods.applePay.onMerchantValidation`. The callback is kept
  stable across renders and excluded from option diffs; adding or removing it recreates the Element.
- Initial release of the React bindings for the Sunbay Checkout Web SDK.
- `CheckoutProvider`: creates the checkout from `options`, recreates it when identity fields change,
  applies `locale`, `appearance`, `billingAddress` and `shippingAddress` changes through
  `updateCheckout`, cancels in-flight creation on unmount (Strict Mode safe), and reports creation
  failures and warnings through `onError` and `onWarning`.
- Hooks: `useCheckout`, `useCheckoutEvent` and `useConfirm` (`pending` is reported as an outcome).
- Element components: `CardElement`, `CardNumberElement`, `CardExpiryElement`, `CardCvcElement`,
  `AddressElement` and `ExpressCheckoutElement`, with `ref` access to the `CheckoutElement`, event
  props and live option updates for `ExpressCheckoutElement`.
- Re-exports of `ErrorCode`, `WARNING_CODES` and the public types of `@sunbay/checkout-sdk-js`.
- ESM and CJS builds with type declarations. Supports React `>=16.9.0 <20.0.0`.

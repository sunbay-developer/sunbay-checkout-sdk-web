# Changelog

All notable changes to `@sunbay/checkout-sdk-js` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The SDK and
`@sunbay/checkout-sdk-protocol` share the same version number.

## [Unreleased]

### Added

- `paymentMethods.applePay.merchantIdentifier`: the merchant's own Apple Merchant ID, required together with
  `onMerchantValidation` (a pair, both creation-only). The runtime sends it with the Apple Pay payment so the
  backend can match the merchant's own Apple Pay configuration (`OWN_MERCHANT`). New protocol field
  `ApplePayOptions.merchantIdentifier`.
- `paymentMethods.applePay.onMerchantValidation` for the `expressCheckout` Element: validate the Apple Pay
  merchant with the merchant's own certificate. Protocol additions: option flag `merchantValidation`,
  internal event `applePayMerchantValidate`, command `applePayMerchantValidated`, capability
  `applePayMerchantValidation`. Requires a checkout runtime that advertises the capability.
- `createCheckout` option `signal` (`AbortSignal`): aborting before the instance resolves rejects
  with the new error code `CANCELLED` and tears down the iframe and transport.
- `ErrorCode.CANCELLED`: the operation was cancelled by the caller, not a failure.

### Changed

- Docs and examples follow the backend v2 open API contract rename: `allowSaveCard` replaces
  `supportStoreCard`, product lines use `quantity`/`unitPrice`, and `create-session` takes no
  `transactionRequestId` (v2 sessions are always multi-attempt). Documentation only, no SDK API
  change.
- Behavior tightening: a `mount()` interrupted by `unmount()` now rejects with `CANCELLED`
  instead of `RUNTIME_LOAD_FAILED`. Code that matched `RUNTIME_LOAD_FAILED` to detect an unmount
  must handle `CANCELLED`. `destroy()` still rejects `INSTANCE_DESTROYED`; real load failures and
  timeouts still reject `RUNTIME_LOAD_FAILED`.

## [0.4.0] - 2026-11-27

### Added

- COF semantic appearance rules, creation-time density/action layouts and default-on `managementEnabled`.
- A COF acceptance Example covering save, reuse, removal and customization.

### Changed

- Docs and examples follow the backend v2 open API contract rename: `allowSaveCard` replaces
  `supportStoreCard`, product lines use `quantity`/`unitPrice`, and `create-session` takes no
  `transactionRequestId` (v2 sessions are always multi-attempt). Documentation only, no SDK API
  change.
- Default wallet buttons to the official plain brand mark. Explicit button types remain supported.

## [0.3.0] - 2026-11-24

### Added

- Card on file (saved cards) in the `card` Element. New optional `createCheckout` option
  `customerAccessSecret` (held in runtime memory only, set once; `null` or blank means none, a
  non-string rejects with `INVALID_OPTIONS`) and new `card` Element option
  `cardOnFile: { enabled?, saveByDefault? }` (fixed at creation). The `card` Element `change` event gains optional
  `cardSource` (`'new' | 'saved'`) and `savePaymentMethod`. `confirm()` is unchanged. New type
  `CardOnFileOptions`. Requires a hosted runtime that supports card on file; without
  `customerAccessSecret` behavior is unchanged.

## [0.2.0] - 2026-11-23

### Added

- `checkout.getPaymentMethods()` returns the session's methods split into `express` (wallets, each
  with the device `available` flag, `undefined` until an `expressCheckout` Element reports it) and
  `regular`. New types `PaymentMethodsView` and `ExpressMethodView` in the protocol package.
- `Element.getState()` returns the last `change` state (`empty`, `complete`, `brand?`, `error?`) of an
  input Element, tracked from construction, so a late `change` subscriber can read the current value.
  New type `ElementState`. The Element now keeps one internal `change` subscription.

## [0.1.1] - 2026-11-20

### Fixed

- `createCheckout({ locale })` now sets the language of the Element iframes from the first frame.
  The locale is appended to every Element iframe src as `&locale=`. Before, the initial `locale`
  was sent to the runtime but never applied, so iframes followed the browser language until
  `updateCheckout({ locale })` was called. Needs a hosted runtime that reads the `locale` query
  parameter; older runtimes keep the browser language.

## [0.1.0] - 2026-11-19

### Added

- `address` Element option `style: 'full' | 'simple'` (default `'full'`). `simple` shows only
  country, address line 1 and postal code (shipping also asks for first and last name). Protocol:
  `AddressElementOptions.style` and the `AddressFormStyle` type. Needs a hosted runtime that
  supports it; older runtimes ignore the option and keep the full form.

- Protocol: `SessionStatus` type (`ACTIVE | COMPLETED | INACTIVE | EXPIRED`, open union) and an
  optional `sessionStatus` on `GetPaymentStatusResp`.

### Changed

- Docs and examples follow the backend v2 open API contract rename: `allowSaveCard` replaces
  `supportStoreCard`, product lines use `quantity`/`unitPrice`, and `create-session` takes no
  `transactionRequestId` (v2 sessions are always multi-attempt). Documentation only, no SDK API
  change.
- Protocol: `GetPaymentStatusResp.txnStatus` is now optional. It can be absent when the session
  is `EXPIRED`. TypeScript code that reads `txnStatus` must handle `undefined`.
- Docs: a session can hold several payment attempts. `failed` ends the attempt, not the session,
  so `confirm()` can be called again and one session can emit several `paymentResult` events.
  Create the session without `transactionRequestId` to enable this.
- Docs: `SESSION_LOAD_FAILED` is also returned when the session is no longer payable.

## [0.0.7] - 2026-10-30

> There is no `@sunbay/checkout-sdk-js@0.0.6`. A `0.0.6` release was started, but the release
> script aborted after publishing `@sunbay/checkout-sdk-protocol@0.0.6` and before publishing the js
> package. To keep the two packages in lockstep, the changes below ship as `0.0.7` for both.
> Do not use protocol `0.0.6`.

### Changed

- Docs and examples follow the backend v2 open API contract rename: `allowSaveCard` replaces
  `supportStoreCard`, product lines use `quantity`/`unitPrice`, and `create-session` takes no
  `transactionRequestId` (v2 sessions are always multi-attempt). Documentation only, no SDK API
  change.
- **Breaking:** `createCheckout()` now requires `checkoutClientSecret` (returned by the backend's
  `create-session` when `sessionType` is `embedded`). A missing, blank or non-string value rejects
  with `INVALID_OPTIONS` before any iframe is created. Existing sessions must be re-created with
  `sessionType: embedded`. The protocol field `InitializeReq.checkoutClientSecret` is optional.
- `confirm()` now resolves only on a terminal outcome (`succeeded` | `failed` | `canceled`).
  A `pending` outcome keeps the Promise waiting. After the watchdog (default 120000 ms,
  `resultTimeoutMs`) it resolves `{ status: 'pending', operationId }`, which is not a failure:
  reconcile with `getPaymentStatus()` and do not retry.
- The confirm slot stays held (`CHECKOUT_BUSY`) until a terminal result, or `destroy()` and a
  new `createCheckout`. A `confirm` command timeout rejects with `paymentStateKnown: false`.
- The hosted runtime is loaded from `/embed/sdk/*`. Deploy the runtime before upgrading the SDK.
- `on()` / `off()` on instances and elements are typed by event name; `element.on` is scoped to
  the element's `elementId`.
- Exceptions thrown by event listeners are rethrown asynchronously (reaching `window.onerror`)
  instead of being swallowed, and no longer break other listeners. This may trigger merchant
  error monitoring.
- TypeScript: the typed `on()` / `off()` generics may turn handler annotations that do not match
  the event payload into compile errors. The `FocusEvent` / `BlurEvent` type re-exports shadow the
  DOM globals unless aliased on import.
- Merchants or WAF / CSP rules that allowlist hosted paths rather than the origin must allow
  `/embed/sdk/*` (a block shows up as a 15 s `RUNTIME_LOAD_FAILED`). Legacy `/sdk/*` remains
  served for SDK <= 0.0.5.
- The handshake only accepts messages from the SDK's own runtime iframe and ignores malformed hellos.

### Runtime behavior changes (apply to all SDK versions once the hosted runtime is deployed)

- The submit lock stays held after an unknown payment state (5xx / network) until a terminal
  result, so a retry gets `CHECKOUT_BUSY`: reconcile with `getPaymentStatus()` and wait.
- Pre-submit wallet failures now emit **both** `error` and a failed `paymentResult` with the same
  `operationId` / `errorId`: de-duplicate by `operationId`.
- The Apple Pay sheet closes as completed when the final state is unknown (the SDK reports
  `pending`): show a "processing, do not pay again" UI.
- Polling continues past the 120 s diagnostic deadline.

### Added

- `confirm({ onOperation, resultTimeoutMs })` options.
- `element.mount(target, { timeoutMs })` (default 30000 ms, rejects `RUNTIME_LOAD_FAILED` and
  removes the iframe). `unmount()` / `destroy()` during loading reject the in-flight `mount()`.
- `error` events carry `method`, `stage` (`WalletErrorStage`), `backendCode`, `traceId`,
  `providerCode` and `paymentStateKnown`; pre-submit wallet failures also emit a failed
  `paymentResult` sharing the `operationId`. `WalletErrorStage` `availability` is reserved and
  not emitted yet.
- Documented `env: 'dev'`, `hostOrigin`, `updateCheckout` and merchant-side handling of
  redirect / 3DS actions (the SDK only emits `paymentStateChange`).

### Fixed

- `destroy()` releases the hosted element; late `elementReady` after cancellation is ignored.
- A `mount()` timeout releases the hosted element, so a retry `mount()` does not hit `ELEMENT_CONFLICT`.

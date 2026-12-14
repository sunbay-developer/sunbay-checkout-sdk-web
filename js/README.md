# @sunbay/checkout-sdk-js

Browser JS SDK for using **Sunbay Checkout** Elements in merchant web pages. Payment UI
renders inside Sunbay-hosted iframes, so card data never touches your page (PCI scope
stays out of your integration).

## Install

```bash
npm install @sunbay/checkout-sdk-js
```

The protocol types (`@sunbay/checkout-sdk-protocol`) come in transitively.

## Quick start

Create the checkout session **server-side** (your backend holds the API key, and creates the
session with `sessionType: 'element'`) and pass the `sessionId` and the returned
`checkoutClientSecret` to the browser.

```ts
import { createCheckout } from '@sunbay/checkout-sdk-js';

const checkout = await createCheckout({ sessionId, checkoutClientSecret });

await checkout.create('cardNumber').mount('#card-number');
await checkout.create('cardExpiry').mount('#card-expiry');
await checkout.create('cardCvc').mount('#card-cvc');

checkout.on('paymentResult', (evt) => console.log(evt.outcome));
const outcome = await checkout.confirm();
```

### `createCheckout` options

| Option | Description |
| --- | --- |
| `sessionId` | Required. Server-created session id. |
| `checkoutClientSecret` | Required. Returned by your backend's `create-session` when `sessionType` is `'element'`. Pass it to the browser over an authenticated HTTPS response only; never put it in a URL or write it to logs. A missing, blank or non-string value rejects with `INVALID_OPTIONS`. |
| `customerAccessSecret` | Optional. Enables saved cards in the `card` Element for an authenticated end user (returned by your backend, for example when `create-session` is called with a `customerId`). Set once; create a new checkout to change it. Never put it in a URL or write it to logs. `null` or blank means not provided, so you can pass the `create-session` value through. Control the behavior with the `card` Element option `cardOnFile: { enabled?, saveByDefault? }` (fixed at creation; recreate the Element to change it). The session must be created with `allowSaveCard: true` (which also requires a `customerId`). |
| `signal` | Optional `AbortSignal`. Aborting before the instance resolves rejects `createCheckout` with `CANCELLED` and tears down the iframe and transport. An already-aborted signal rejects without creating an iframe. `CANCELLED` is a caller-initiated cancel, not a failure. |
| `env` | `'test' \| 'prod'`, default `'prod'`. Which Sunbay checkout environment the SDK connects to. When omitted, the SDK connects to production. A sandbox API key still runs the flow in the sandbox whichever you choose. |
| `hostOrigin` | Overrides the checkout origin (no trailing slash) and takes precedence over `env`. Leave it unset unless Sunbay tells you to set it. |
| `locale` | UI locale, e.g. `'en-US'`, `'zh-CN'`. |
| `appearance` | `{ variables, rules, colorScheme }` (whitelisted design variables, no arbitrary CSS). |
| `paymentMethods` | `{ hide?: string[]; order?: string[] }` - subtract/sort only, using backend identifiers (`CARD` = all card brands, `APPLE_PAY`, `GOOGLE_PAY`, or a raw method such as `AMEX`; case-sensitive). Unknown identifiers are ignored with a `warning` event. Not the same as the Express Element's `paymentMethods`. |
| `billingAddress` / `shippingAddress` | Optional host-collected addresses. When complete, Apple Pay / Google Pay do not ask the user again, and card `confirm()` uses them as the default. Ignored (with a `warning`) if our Address Element of that mode is used. See `docs/api/api.md`. |

## Elements

`checkout.create(type, options?)` returns a handle; call `mount(target, { timeoutMs? })`
with a CSS selector or an empty `HTMLElement`.

| Type | Options | Notes |
| --- | --- | --- |
| `card` | `showBillingAddress`, `showShippingAddress`, `showPostalCode`, `appearance` | Combined card form. Exclusive with split fields. |
| `cardNumber` / `cardExpiry` / `cardCvc` | `appearance` | Split fields. Exclusive with `card`. |
| `address` | `mode: 'billing' \| 'shipping'` (required), `style: 'full' \| 'simple'` (default `'full'`), `appearance` | One per mode. `simple` = country, address line 1, postal code (+ first and last name for shipping). |
| `expressCheckout` | `paymentMethods.applePay` / `googlePay` (`false` hides; or `{ buttonTheme, buttonType }`), `layout.maxColumns`, `buttonHeight` (30-64, default 40) | Singleton. Wallet buttons. |

Handle methods: `mount`, `unmount`, `update(patch)`, `destroy`, `getStatus`,
`getAvailableWallets` (express), `getState` (inputs), `on`, `off`. A conflicting `create` throws `ELEMENT_CONFLICT`.

## Events

`checkout.on(name, handler)` and `element.on(name, handler)` are typed by event name
(`EventPayloadMap`). `element.on` only receives events whose `elementId` is that
element's; payloads without an `elementId` pass through. Events are not replayed after
registration. Handler exceptions are isolated and rethrown asynchronously (they reach
`window.onerror` and never break other listeners).

| Event | Payload | Fired when |
| --- | --- | --- |
| `elementReady` | `{ elementId, availableWallets? }` | Element finished loading. |
| `ready` | `{ elementId }` | Input field is ready for input. |
| `change` | `{ elementId, empty, complete, error?, brand? }` | Field state changes (never the value). |
| `focus` / `blur` | `{ elementId }` | Field focus changes. |
| `loadError` | `{ elementId, error }` | Element failed to load. |
| `expressAvailabilityChange` | `{ availableWallets }` | Wallet availability changes. |
| `paymentStateChange` | `{ operationId, method, state, action? }` | Intermediate state, e.g. requires action. |
| `paymentResult` | `{ operationId, method, outcome }` | A payment outcome was produced. |
| `error` | `{ operationId?, method?, stage?, error }` | Asynchronous error (wallet flows etc.). |
| `warning` | `{ code, ignored, reason }` | Non-fatal: merchant input was ignored. Codes are the cross-platform `WARNING_CODES` registry (see `docs/api/api.md`). Warnings raised during `createCheckout` are replayed to the first listener. |

## Payment result semantics

`await checkout.confirm(opts?)` resolves **only** on a terminal outcome:
`succeeded`, `failed` or `canceled`. If none arrives within the watchdog (default
120 s; per call `resultTimeoutMs`) it resolves `{ status: 'pending', operationId }`.

- `pending` or any unknown state is **not a failure**. Do **not** retry or let the user
  pay again. Reconcile with `getPaymentStatus()` (`txnStatus`: `I|S|F|R`) and wait for the
  terminal `paymentResult` event.
- `failed` ends the attempt, not the session: on a v2 session (always multi-attempt; `create-session` takes no
  `transactionRequestId`) the buyer can retry, so one session may emit several
  `paymentResult` events. De-duplicate by `operationId`; the first `succeeded` is final.
- The confirm slot stays held (`CHECKOUT_BUSY`) until a terminal result arrives, or you
  call `destroy()` and create a new instance with `createCheckout`. This also applies
  after the watchdog resolved `pending`.
- If the `confirm` command itself times out, the Promise rejects with
  `paymentStateKnown: false`: reconcile, do not retry. Use `confirm({ onOperation })` to
  capture the `operationId` early.

### Express wallets

A wallet button click has no Promise. Listen for **both** `paymentResult` and `error`
on the instance. What is emitted depends on where the failure happens:

- Pre-submit wallet failures (merchant validation, authorization, runtime) emit **both**
  `error` and a failed `paymentResult`, sharing `operationId` and `error.errorId`;
  de-duplicate by `operationId`.
- Definitive backend rejections after submit emit only `paymentResult(failed)`, with
  `backendCode` / `traceId` in `outcome.error`.
- Unknown states (5xx / network) emit `paymentResult(pending)` plus
  `error { paymentStateKnown: false }`.
- A second authorization while another payment is in flight emits only `error`
  (`CHECKOUT_BUSY`) and no failed `paymentResult`.

```ts
const seen = new Set<string>();
checkout.on('paymentResult', (e) => {
    if (seen.has(e.operationId)) return;
    seen.add(e.operationId);
    showOutcome(e.outcome);
});
checkout.on('error', (e) => {
    if (e.operationId && seen.has(e.operationId)) return; // already handled
    reportError(e.error, e.method, e.stage);
});
```

Cancel (`outcome.status === 'canceled'`) emits only `paymentResult`, no `error`.

**Apple Pay:** when the final state is unknown the Apple Pay sheet closes as completed
while the SDK reports `pending`. Show your own "processing, do not pay again" UI.

### Errors (`CheckoutError`)

| Field | Meaning |
| --- | --- |
| `code`, `message` | Stable SDK code and display message. |
| `category` | `configuration \| validation \| network \| runtime \| payment`. |
| `errorId` | Unique id; shared by the `error` event and failed `paymentResult`. |
| `traceId` | Backend trace id, when available (quote it to support). |
| `backendCode` | Backend business code passthrough. |
| `providerCode` | Sanitized wallet provider error name. |
| `paymentStateKnown` | `false`: outcome unknown, reconcile before any retry. |

The `error` event also carries `method` (`'card' \| 'applePay' \| 'googlePay'`) and
`stage` (`WalletErrorStage`): `merchantValidation`, `authorization`, `submit`, `poll`,
`runtime`. `availability` is reserved and not emitted yet. `stage` may also be set for
card confirms (`submit` / `poll`).

### Runtime behavior changes (apply to all SDK versions once the hosted runtime is deployed)

- The submit lock stays held after an unknown payment state (5xx / network) until a terminal
  result, so a retry gets `CHECKOUT_BUSY`. Reconcile with `getPaymentStatus()` and wait.
- Pre-submit wallet failures emit **both** `error` and a failed `paymentResult` with the same
  `operationId` / `errorId`; de-duplicate by `operationId`.
- The Apple Pay sheet closes as completed when the final state is unknown (the SDK reports
  `pending`). Show a "processing, do not pay again" UI.
- Polling continues past the 120 s diagnostic deadline.
- If you allowlist hosted **paths** (WAF / CSP `frame-src`) rather than the origin, allow
  `/embed/sdk/*`. A block shows up as a 15 s `RUNTIME_LOAD_FAILED`.

### Redirect / 3DS

`paymentStateChange` may carry an `action`. The SDK **does not** perform redirects or
challenges: it only emits the event. Your page must handle the action.

## Lifecycle

- `mount(target, { timeoutMs })` times out after 30 s by default: the iframe is removed
  and it rejects `RUNTIME_LOAD_FAILED`.
- `unmount()` while an element is loading rejects the in-flight `mount()` with `CANCELLED`
  (a caller cancel, not a failure; the same code `createCheckout` uses when its `signal` aborts).
  `destroy()` rejects it with `INSTANCE_DESTROYED`. A load failure or timeout rejects
  `RUNTIME_LOAD_FAILED`. If you call `mount()` without
  `catch`/`await`, that surfaces as an **unhandled rejection**; always handle it.
- `checkout.updateCheckout({ locale?, appearance?, billingAddress?, shippingAddress? })` hot-switches locale/appearance and replaces the host-provided addresses.
- `getSession()`, `refresh()`, `getPaymentStatus()` read session/payment state. `getPaymentMethods()` splits the methods into `express` (wallets, with device `available`) and `regular`.
- `checkout.destroy()` is idempotent, removes all iframes, and later calls reject/throw
  `INSTANCE_DESTROYED`. Calling `destroy()` while a `confirm()` is pending rejects that
  `confirm()` with `INSTANCE_DESTROYED`.

## Security model

Card data is entered only in Sunbay-hosted iframes, encrypted and sent straight to
Sunbay. It never crosses the SDK boundary or reaches your page.

## Versioning

The JS SDK and the protocol contract are released in lockstep with the same version.

## COF management and layout

`CardOnFileOptions.managementEnabled?: boolean` defaults to `true`. Set it to `false` to hide card management and reject removal inside the hosted runtime. Saved-card selection, new-card entry and the save checkbox remain available when COF itself is enabled.

`CardOnFileOptions.layout` accepts `density?: 'comfortable' | 'compact'` and `actions?: 'inline' | 'stacked'`, defaulting to `comfortable` and `inline`. These options are fixed at Element creation. Recreate the Element to change them.

COF inherits global appearance colors, fonts, border and radius. `AppearanceRuleTarget` additionally supports `savedCardList`, `savedCard`, `savedCard:selected`, `savedCardDetails`, `savedCardExpiry`, `savedCardActions`, `savedCardAction`, `savedCardRemove`, `savedCardConfirmation`, and `savedCardError`. The existing CSS property/value whitelist applies. Global and per-Element appearance precedence and live `updateCheckout` support are unchanged.

```js
const card = checkout.create('card', {
    cardOnFile: {
        managementEnabled: false,
        layout: { density: 'compact', actions: 'stacked' },
    },
});
```

The switch controls SDK interactions, while backend credentials and scopes govern server authorization.

## Apple Pay merchant validation by the merchant

By default the platform validates the Apple Pay merchant with its own certificate. A merchant that
holds its own Apple Merchant ID and Merchant Identity certificate can validate with it instead, by
passing `onMerchantValidation` to the `expressCheckout` Element:

```ts
checkout.create('expressCheckout', {
    paymentMethods: {
        applePay: {
            // Your own Apple Merchant ID. It is required together with onMerchantValidation.
            merchantIdentifier: 'merchant.com.example',
            // Call your own server; it asks Apple for the merchant session with your certificate.
            onMerchantValidation: async ({ validationUrl }) => {
                const res = await fetch('/apple-pay/validate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ validationUrl }),
                });
                return { session: await res.json() }; // the Apple merchant session object
            },
        },
    },
});
```

- `merchantIdentifier` and `onMerchantValidation` are a pair: set both or neither. The identifier is
  your Apple Merchant ID (it starts with `merchant.`); the runtime sends it with the Apple Pay payment
  so the platform can match your own Apple Pay configuration.
- Resolve with `{ session }`, the merchant session object Apple returned. Reject to fail the
  validation; the SDK then emits the `error` event with `method: 'APPLE_PAY'` and
  `stage: 'merchantValidation'`.
- `session` must be a plain JSON object of at most 64 KB. Validation must finish within about 20
  seconds. After that the Apple sheet has already failed and a later result is ignored by the
  runtime, but your callback keeps running until it settles, so set your own timeout on the call to your server.
- **Your server must check that `validationUrl` points to an Apple host before requesting it.**
  The SDK does not check it for you.
- Both options are read when the Element is created. `update()` rejects them with `INVALID_OPTIONS`.
- If the checkout runtime does not support it yet, `create('expressCheckout', ...)` throws
  `UNSUPPORTED_CAPABILITY` instead of falling back to the platform certificate.

## Wallet button defaults

Apple Pay and Google Pay default to `buttonType: 'plain'`, displaying their official brand marks without an additional action label. Explicit `paymentMethods.applePay.buttonType` and `paymentMethods.googlePay.buttonType` choose each provider's supported wording. For example, use Apple `buy` and Google `pay`. Rendering and typography follow the provider's official button implementation.

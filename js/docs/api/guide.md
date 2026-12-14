# Sunbay Checkout JS SDK — Integration Guide

`@sunbay/checkout-sdk-js` is the browser JavaScript SDK for embedding Sunbay
Checkout into a merchant web page. It renders payment UI — split or combined
card fields, an address form, and Apple Pay / Google Pay express buttons —
inside **secure, Sunbay-hosted iframes**, so that **card data never touches the
merchant page**.

For the complete, type-by-type API reference see [`api.md`](./api.md).

Using React? The `@sunbay/checkout-sdk-react` package wraps this SDK in a provider, Element
components and hooks (`CheckoutProvider`, `CardElement`, `useConfirm`). See its
[README](../../../react/README.md).

---

## Table of contents

1. [Overview](#1-overview)
2. [Installation](#2-installation)
3. [Quick start](#3-quick-start)
4. [Core concepts](#4-core-concepts)
5. [Features](#5-features)
6. [Examples](#6-examples)
7. [Theming & appearance](#7-theming--appearance)
8. [Events](#8-events)
9. [Error handling](#9-error-handling)
10. [Security & PCI model](#10-security--pci-model)
11. [Testing wallets](#11-testing-wallets)

---

## 1. Overview

The SDK has a **single async entry point**, `createCheckout(options)`, which
resolves to a `CheckoutInstance`. From the instance you `create(...)` one or more
`CheckoutElement` handles, `mount(...)` them into your DOM, and finally
`confirm()` a card payment or let the express wallet buttons drive their own
payment.

```
createCheckout(options) ──▶ CheckoutInstance
                                 │
                                 ├─ create('cardNumber')  ──▶ CheckoutElement ──▶ mount('#card-number')
                                 ├─ create('cardExpiry')  ──▶ CheckoutElement ──▶ mount('#card-expiry')
                                 ├─ create('cardCvc')     ──▶ CheckoutElement ──▶ mount('#card-cvc')
                                 ├─ create('expressCheckout') ─▶ CheckoutElement ─▶ mount('#express')
                                 │
                                 └─ confirm() ──▶ PaymentOutcome
```

Architecturally the SDK orchestrates a handshake with the Sunbay-hosted runtime
loaded in a **hidden main iframe**, then mounts **visible child iframes** for
each Element. All card data lives exclusively inside those hosted iframes; the
SDK only relays protocol envelopes (never card values).

### What you need from your backend

A checkout session is created **server-side** by your backend (it holds the
merchant API key). The browser only ever receives a `sessionId`. Amount,
currency, product lines, and the merchant's address-collection requirements all
come from the session — the client cannot override them.

To let the buyer retry after a failed payment (change the payment method or try again
until it succeeds), use the v2 `create-session` endpoint: its sessions are always multi-attempt and the request
takes no `transactionRequestId`. The single-pay mode (session payable only once) exists only on
the deprecated v1 endpoint.

Create the session with the v2 `create-session` endpoint and hand these values to the browser over
an authenticated HTTPS response:

| Request / response field | What to do |
| --- | --- |
| `sessionType: 'embedded'` | Required for the web SDK. With the default `hosted_page` the response has no `checkoutClientSecret`, so the SDK cannot be used. |
| `sessionId`, `checkoutClientSecret` | Returned for `embedded` sessions. Pass both to `createCheckout`. |
| `customerId` + `allowSaveCard: true` | Enables saved cards. `customerId` is required when `allowSaveCard` is `true`. Saved cards are only supported for `embedded` and `sdk` sessions. Hosted Checkout (`hosted_page`) does not support them. |
| `customerAccessSecret` | Returned only when the request carried a `customerId`. Pass it to `createCheckout` so the `card` Element can list, save and use saved cards. |
| `notifyUrl` | Optional. Without it no webhook is sent. With it, the final result arrives as `checkout.session.result` with `orderStatus` `S` (paid), `F` (failed) or `C` (closed). |
| `timeExpire` | A session is valid for 30 minutes. After it expires or is closed, create a new session with a **new** `referenceOrderId` (one session per order). |

The result the SDK returns in the browser (`paymentResult`, `confirm()`) is for updating your UI.
Fulfil the order from the webhook or a query-session call, not from the browser alone.

**Sandbox vs. production.** Use a sandbox API key on your backend to create the session and the whole
flow runs in the shared Sunbay sandbox, and the SDK needs no extra setting for it. The SDK connects to
the production checkout by default (`env` defaults to `prod`).

---

## 2. Installation

### npm / pnpm / yarn (ESM or CJS)

```bash
npm install @sunbay/checkout-sdk-js
```

```ts
import { createCheckout } from '@sunbay/checkout-sdk-js';
```

The package ships ESM (`import`), CommonJS (`require`), and TypeScript type
declarations. It has no runtime dependencies other than the shared protocol
contract package.

Only npm installation is supported. There is no public CDN or `<script>` build.

### Requirements

- A modern browser with `postMessage`, `MessageChannel`, and `ResizeObserver`.
- A valid `sessionId` and its `checkoutClientSecret`, both obtained from your server.
- Network access to the Sunbay-hosted checkout origin. It is `https://checkout.sunbay.us` by default;
  `env` and `hostOrigin` select another one (see `api.md` → Environments).

---

## 3. Quick start

```ts
import { createCheckout } from '@sunbay/checkout-sdk-js';

// 1. Create the checkout instance from a server-created session.
const checkout = await createCheckout({
    sessionId, // obtained from your backend
    checkoutClientSecret, // returned by create-session
    env: 'prod',
});

// 2. Mount Elements into your DOM. (Split card fields shown here.)
await checkout.create('cardNumber').mount('#card-number');
await checkout.create('cardExpiry').mount('#card-expiry');
await checkout.create('cardCvc').mount('#card-cvc');

// 3. (Optional) Express wallets render their own buttons.
const express = checkout.create('expressCheckout');
express.on('expressAvailabilityChange', (evt) => {
    console.log('available wallets:', evt.availableWallets);
});
await express.mount('#express');

// 4. Confirm a card payment; the result arrives as a PaymentOutcome.
checkout.on('paymentResult', (evt) => console.log('result event:', evt));

try {
    const outcome = await checkout.confirm();
    if (outcome.status === 'succeeded') {
        // show success UI; outcome.txnId is the transaction id
    }
} catch (err) {
    // CheckoutError — e.g. VALIDATION_ERROR, CHECKOUT_BUSY
}
```

> The `confirm()` Promise resolves with the **terminal** `PaymentOutcome`. It
> may also resolve with `status: 'pending'`, which is **not** a terminal state —
> see [Payment outcomes](./api.md#payment-outcomes).

---

## 4. Core concepts

### CheckoutInstance

Represents one client-side payment context. A single instance can manage
multiple Elements and drives a single card `confirm()` at a time.

- `checkoutId` — a client-side instance id, distinct from the backend
  `sessionId`.
- `runtimeId` — negotiated with the hosted runtime during the handshake.
- `capabilities` — the capability set the hosted runtime advertised.

### CheckoutElement

A handle to one piece of payment UI rendered in its own iframe. Element types:

| Type              | Description                                        | Input actions (`focus`/`blur`/`clear`) |
| ----------------- | -------------------------------------------------- | --------------------------------------- |
| `card`            | Combined card input area (optionally with address) | yes                                     |
| `cardNumber`      | Standalone card-number field                       | yes                                     |
| `cardExpiry`      | Standalone expiry field                            | yes                                     |
| `cardCvc`         | Standalone CVC field                               | yes                                     |
| `address`         | Billing or shipping address form                   | yes                                     |
| `expressCheckout` | Apple Pay / Google Pay button cluster              | no                                      |

Element state machine: `created → loading → ready → destroyed`, with
`loadError` as a side branch if loading fails.

### Mutual-exclusion rules

Within one instance, `create(...)` enforces:

- The combined `card` Element and any split field (`cardNumber` / `cardExpiry` /
  `cardCvc`) are **mutually exclusive**.
- The same split card field type cannot be created twice.
- An `address` Element with the same `mode` (`billing` / `shipping`) cannot be
  duplicated.
- `expressCheckout` is a **singleton**.

Violations throw `ELEMENT_CONFLICT`. Destroying an Element frees its slot, so a
mutually-exclusive Element of the same kind can be recreated afterwards (useful,
for example, to switch express button options which require rebuilding the
iframe).

### Session is authoritative

`sessionId` cannot be replaced during the instance lifecycle; to switch sessions,
`destroy()` and create a new instance. Amount, currency, and the backend's
`collectBillingAddress` / `collectShippingAddress` requirements all come from the
session.

A session also has its own status (`ACTIVE`, `COMPLETED`, `INACTIVE`, `EXPIRED`), separate
from the latest transaction's `txnStatus`. A failed attempt leaves a multi-attempt session
`ACTIVE`, so `confirm()` can be called again. Once the buyer has paid, treat the
`paymentResult` event and your backend's query-session as the source of truth.

---

## 5. Features

- **Hosted, PCI-conscious card capture** — card data is entered and RSA-encrypted
  inside Sunbay-hosted iframes and sent directly to the backend; it never passes
  through the merchant page or the SDK message channel.
- **Split or combined card UI** — use the combined `card` Element or compose
  `cardNumber` / `cardExpiry` / `cardCvc` separately.
- **Address collection** — mount billing and/or shipping `address` Elements, or
  show address inside the combined `card` Element.
- **Express wallets** — a single `expressCheckout` Element renders Apple Pay and
  Google Pay buttons, with per-wallet theme/type and a global button height.
- **Appearance customization** — a whitelisted set of design variables and
  controlled semantic rules, plus a light/dark/auto color scheme. No arbitrary
  CSS (cross-origin + PCI).
- **Auto-sizing iframes** — Element iframes report their content height and the
  SDK resizes the outer iframe automatically (width stays 100%).
- **Payment method filtering** — subtract or reorder the session's methods on the
  client; you cannot enable methods the session did not allow.
- **Typed events** — subscribe to element and checkout-level events with typed
  payloads (re-exported for TypeScript consumers).

---

## 6. Examples

### 6.1 Combined card Element with billing address

```ts
const checkout = await createCheckout({ sessionId, checkoutClientSecret, env: 'prod' });

const card = checkout.create('card', {
    showBillingAddress: true,
    showPostalCode: true,
});
await card.mount('#card');

const outcome = await checkout.confirm({
    customerName: 'Jane Doe',
    email: 'jane@example.com',
});
```

### 6.2 Split card fields with a separate address Element

```ts
const checkout = await createCheckout({ sessionId, checkoutClientSecret, env: 'prod' });

await checkout.create('cardNumber').mount('#card-number');
await checkout.create('cardExpiry').mount('#card-expiry');
await checkout.create('cardCvc').mount('#card-cvc');

const billing = checkout.create('address', { mode: 'billing' });
await billing.mount('#billing');
// Short form: country, address line 1 and postal code only.
// checkout.create('address', { mode: 'billing', style: 'simple' });

const outcome = await checkout.confirm();
```

### 6.2b Hide or reorder payment methods

```ts
const checkout = await createCheckout({
    sessionId,
    checkoutClientSecret,
    env: 'prod',
    // Backend identifiers, case-sensitive: CARD = all card brands.
    paymentMethods: { hide: ['APPLE_PAY'], order: ['CARD', 'GOOGLE_PAY'] },
});

// Unknown / unavailable identifiers never fail createCheckout; they are reported once
// (warnings raised during createCheckout go to the first listener you register):
checkout.on('warning', (w) => console.warn(w.code, w.ignored, w.reason));
```

This filters the session's methods everywhere (returned list, Express buttons, card brand icons).
`order` only changes the returned list and the card brand icon order — your page layout is yours, and
Express always shows Apple Pay before Google Pay.
To toggle or style the Express wallet buttons themselves, use the Express Element's own
`paymentMethods` option (see 6.3) — it is a different option.

### 6.2c Pass an address you already collected

```ts
const checkout = await createCheckout({
    sessionId,
    checkoutClientSecret,
    billingAddress: { country: 'US', city: 'San Francisco', line1: '1 Market St', postalCode: '94105' },
    shippingAddress: {
        country: 'US', city: 'Los Angeles', line1: '2 Sunset Blvd', postalCode: '90001',
        recipientName: 'Jane Doe', phone: '+13105550100',
    },
});

// Later, when your form changes:
await checkout.updateCheckout({ shippingAddress: newShippingAddress });
```

Apple Pay / Google Pay then skip asking for any address that is **complete** (shipping needs a name and
phone too). If you use our Address Element for a mode, that Element wins and the address passed here is
ignored with a `warning`. See `api.md` → "Host-provided addresses".

### 6.2d Saved cards (card on file)

```ts
const checkout = await createCheckout({
    sessionId,
    checkoutClientSecret,
    // Issued by your backend for the signed-in end user (create-session with a customerId).
    // null or blank means "not provided": the card Element then shows no saved cards.
    customerAccessSecret,
});

const card = checkout.create('card', {
    cardOnFile: { enabled: true, saveByDefault: false },
});
await card.mount('#card');

card.on('change', (e) => {
    // 'saved': a saved card is selected and e.complete is true.
    // 'new': a new card is being typed; e.complete stays false, confirm() validates it.
    console.log(e.cardSource, e.savePaymentMethod);
});

const outcome = await checkout.confirm();
```

Card on file is in effect only when the session was created with `allowSaveCard: true` (which requires a `customerId`),
`cardOnFile.enabled` is not `false`, and `customerAccessSecret` was passed. The host can turn it off,
never on. `cardOnFile` is fixed at creation: recreate the Element to change it. Hand
`customerAccessSecret` to the browser over an authenticated HTTPS response, and never put it in a URL
or write it to logs. See `api.md` → `CardOnFileOptions`.

### 6.3 Express checkout (Apple Pay / Google Pay)

```ts
const checkout = await createCheckout({ sessionId, checkoutClientSecret, env: 'prod' });

const express = checkout.create('expressCheckout', {
    paymentMethods: {
        applePay: { buttonType: 'buy', buttonTheme: 'black' },
        googlePay: { buttonType: 'pay' },
    },
    buttonHeight: 48,
    layout: { maxColumns: 2 },
});

// React to wallet availability (buttons only render for available wallets).
express.on('expressAvailabilityChange', (evt) => {
    const { applePay, googlePay } = evt.availableWallets;
    toggleWalletSectionHeader(applePay || googlePay);
});

await express.mount('#express');

// Wallets drive their own confirmation; observe the result via events.
checkout.on('paymentResult', (evt) => {
    if (evt.outcome.status === 'succeeded') showSuccess(evt.outcome.txnId);
});
```

> `expressCheckout` buttons are **triggered by the user** (a real click/tap
> gesture is required to open the wallet sheet). The SDK completes the payment
> after the wallet confirmation — you do **not** call `confirm()` for wallet
> payments.

### 6.4 Field validation state

```ts
const number = checkout.create('cardNumber');
number.on('change', (evt) => {
    // evt: { elementId, empty, complete, error?, brand? }
    if (evt.error) showFieldError('#card-number', evt.error.message);
    if (evt.brand) showBrandIcon(evt.brand);
});
await number.mount('#card-number');

// Events are not replayed, so set the initial Pay button state by reading the snapshot:
payButton.disabled = !number.getState()?.complete;
```

### 6.5 Cleaning up

```ts
// Keep the handle, release the remote element (can be remounted later):
await card.unmount();

// Permanently release a single Element:
card.destroy();

// Release the whole instance (elements, listeners, pending confirm, transport):
checkout.destroy();
```

`destroy()` does **not** cancel a backend order. After `destroy()`, any call
other than `destroy()` / `off()` throws `INSTANCE_DESTROYED`.

---

## 7. Theming & appearance

Appearance is passed at creation time via `createCheckout({ appearance })` and
can be changed at runtime via `checkout.updateCheckout({ appearance })`. The
initial appearance is serialized into each Element's iframe `src` so the first
frame renders correctly with no flash.

Appearance has three parts:

### 7.1 Color scheme

```ts
await createCheckout({
    sessionId,
    checkoutClientSecret,
    appearance: { colorScheme: 'dark' }, // 'light' | 'dark' | 'auto'
});
```

SDK iframes default to **light**. `'auto'` follows the host/system preference.
Switch at runtime:

```ts
await checkout.updateCheckout({ appearance: { colorScheme: 'dark' } });
```

### 7.2 Design variables (whitelisted)

```ts
await createCheckout({
    sessionId,
    checkoutClientSecret,
    appearance: {
        variables: {
            colorPrimary: '#2266ee',
            colorBackground: '#ffffff',
            colorText: '#111827',
            colorBorder: '#d1d5db',
            colorDanger: '#dc2626',
            borderRadius: '8px',
            fontFamily: 'Inter, system-ui, sans-serif',
        },
    },
});
```

Only the whitelisted keys above are honored; everything else is validated and
discarded by the hosted side.

### 7.3 Controlled semantic rules

Fine-tune specific anchors inside the iframe. You provide **semantic keys** (not
raw selectors); the hosted side generates the selectors and whitelist-validates
every property/value.

```ts
await createCheckout({
    sessionId,
    checkoutClientSecret,
    appearance: {
        rules: {
            input: { padding: '12px' },
            'input:focus': { 'box-shadow': '0 0 0 2px #2266ee' },
            'input:invalid': { color: '#dc2626' },
            label: { 'font-weight': '600' },
            error: { 'font-size': '12px' },
            cardBrand: { opacity: '0.9' },
            cvvIcon: { opacity: '0.7' },
        },
    },
});
```

> Because Elements render in cross-origin iframes and the product is PCI-scoped,
> **arbitrary CSS/HTML is not allowed**. Only the whitelisted variables and the
> controlled rule anchors above are supported.

See [`api.md` → Appearance types](./api.md#appearance-types) for the full list of
variables and rule targets.

---

## 8. Events

Register handlers with `on(event, handler)` and remove them with
`off(event, handler)`. Historical events are **not** replayed after you
subscribe, so bind listeners **before** `mount()` / `confirm()`. To read the current
value instead of waiting for an event, use `Element.getState()` (input fields),
`Element.getAvailableWallets()` (express) and `checkout.getPaymentMethods()` (which wallets and
other methods to render).

> `on()` returns `void` (it does not return an unsubscribe function). Keep a
> reference to the handler and pass it to `off()` to unsubscribe.

Element-level events (`change`, `focus`, `blur`, `ready`, `elementReady`,
`loadError`) carry an `elementId`; filter by your Element's `elementId` if you
share handlers across Elements. Checkout-level events (`paymentResult`,
`paymentStateChange`, `error`) are registered on the instance.

See [Events in api.md](./api.md#events) for every event name and payload.

---

## 9. Error handling

All SDK errors are structured `CheckoutError` objects:

```ts
interface CheckoutError {
    code: string; // machine-readable, e.g. 'VALIDATION_ERROR'
    message: string; // display message
    category: 'configuration' | 'validation' | 'network' | 'runtime' | 'payment';
    errorId: string;
    elementId?: string;
    field?: string;
    traceId?: string;
}
```

- **Synchronous configuration/usage errors** are thrown (e.g. `create(...)` with
  a conflict throws `ELEMENT_CONFLICT`; using a destroyed instance throws
  `INSTANCE_DESTROYED`).
- **Async flow errors** reject the returned Promise (e.g. `confirm()` rejects
  `CHECKOUT_BUSY` when a confirmation is already in progress, or
  `VALIDATION_ERROR` when card validation fails).
- **A real payment decline is a `PaymentOutcome`** with `status: 'failed'`, not a
  thrown error.

Use `code` for program logic and `message` for display. There is intentionally
**no generic `retryable` flag** — decide retries from the specific code (see the
[error code table](./api.md#error-codes)) to avoid accidental double-charges.

```ts
try {
    const outcome = await checkout.confirm();
    switch (outcome.status) {
        case 'succeeded':
            /* terminal success */ break;
        case 'failed':
            showError(outcome.error.message); break;
        case 'canceled':
            /* user canceled the current interaction, not the order */ break;
        case 'pending':
            // NOT terminal — poll getPaymentStatus() or wait for a later
            // paymentResult event; never re-charge based on pending.
            break;
    }
} catch (err) {
    const e = err as CheckoutError;
    if (e.code === 'CHECKOUT_BUSY') {
        /* a confirm is already running */
    }
}
```

---

## 10. Security & PCI model

- **Card data never touches the merchant page.** It is entered inside
  Sunbay-hosted iframes, RSA-encrypted there, and sent directly to the backend.
  The SDK, its transport envelopes, and the iframe message channel never carry
  card values (plaintext or ciphertext).
- **Origin-pinned messaging.** The transport only accepts `postMessage` events
  whose `origin` equals the hosted origin and whose envelope `checkoutId`
  matches the instance. Iframe auto-height messages are additionally verified by
  `event.source === iframe.contentWindow`.
- **No card data in appearance or events.** Appearance only carries display
  configuration; public events only expose allowed states such as `empty`,
  `complete`, `brand`, and `error` — never a card value. There is no
  `getValue()` for card data.
- **Keep your API key server-side.** Sessions are created by your backend; the
  browser only receives a `sessionId`.

---

## 11. Testing wallets

Test Apple Pay and Google Pay on real devices over HTTPS. Google Pay needs a signed-in Google
account with a test card, and Apple Pay needs Safari on an Apple device with a card in Wallet. In an
ordinary desktop browser the available-wallet set may be empty and the buttons do not render. This
is expected and does not affect the card payment path.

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

## Wallet button defaults

Apple Pay and Google Pay default to `buttonType: 'plain'`, displaying their official brand marks without an additional action label. Explicit `paymentMethods.applePay.buttonType` and `paymentMethods.googlePay.buttonType` choose each provider's supported wording. For example, use Apple `buy` and Google `pay`. Rendering and typography follow the provider's official button implementation.

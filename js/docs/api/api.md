# Sunbay Checkout JS SDK — API Reference

Complete reference for `@sunbay/checkout-sdk-js`. For a narrative walkthrough and
examples, see [`guide.md`](./guide.md).

All types prefixed with the protocol contract are re-exported from
`@sunbay/checkout-sdk-js` for TypeScript consumers, so you can import them
directly from the SDK package.

---

## Table of contents

- [Package exports](#package-exports)
- [`createCheckout`](#createcheckout)
- [`CheckoutInstance`](#checkoutinstance)
- [`CheckoutElement`](#checkoutelement)
- [Element types & options](#element-types--options)
- [Appearance types](#appearance-types)
- [Session & payment types](#session--payment-types)
- [Payment outcomes](#payment-outcomes)
- [Events](#events)
- [Error codes](#error-codes)
- [Environments & timeouts](#environments--timeouts)

---

## Package exports

```ts
import {
    createCheckout,
    CheckoutInstance,
    CheckoutElement,
    ErrorCode,
    version,
} from '@sunbay/checkout-sdk-js';

import type {
    CreateCheckoutOptions,
    CheckoutInstanceOptions,
    ConfirmOptions,
    CheckoutElementOptions,
    Env,
    // protocol types (re-exported)
    ErrorCodeValue,
    CheckoutError,
    CheckoutErrorCategory,
    PaymentOutcome,
    PublicSessionView,
    PublicPaymentMethod,
    PublicProductLine,
    PaymentMethod,
    PaymentMethodFilter,
    Appearance,
    AddressInfo,
    TxnStatus,
    ElementType,
    ElementOptions,
    ElementStatus,
    CardElementOptions,
    CardOnFileOptions,
    CardFieldElementOptions,
    AddressElementOptions,
    AddressFormStyle,
    ExpressCheckoutElementOptions,
} from '@sunbay/checkout-sdk-js';
```

| Export            | Kind    | Description                                                   |
| ----------------- | ------- | ------------------------------------------------------------- |
| `createCheckout`  | function | The single async entry point. Returns a `CheckoutInstance`.  |
| `CheckoutInstance` | class   | The checkout instance handle.                                |
| `CheckoutElement` | class   | The Element handle.                                          |
| `ErrorCode`       | const   | Object map of error code string constants.                   |
| `version`         | string  | The SDK package version (injected at build time).            |

Install the SDK from npm. Loading it through a `<script>` tag or a CDN is not supported.

---

## `createCheckout`

```ts
function createCheckout(opts: CreateCheckoutOptions): Promise<CheckoutInstance>;
```

Creates a checkout instance. Internally it: generates a `checkoutId`, resolves
the hosted origin, loads a hidden main iframe, awaits the runtime handshake
(`RuntimeHello`, 15s timeout), negotiates a common protocol major version, sends
`initialize`, and resolves a ready `CheckoutInstance`.

The returned Promise **rejects** when:

- the handshake times out → `RUNTIME_LOAD_FAILED`;
- the `signal` option aborts before the instance resolves → `CANCELLED`;
- there is no common protocol major version → `PROTOCOL_UNSUPPORTED`;
- `initialize` fails (e.g. session load error) → the corresponding
  `CheckoutError`.

### `CreateCheckoutOptions`

```ts
interface CreateCheckoutOptions {
    sessionId: string; // required — server-created session id
    checkoutClientSecret: string; // required — per-session secret returned by create-session
    customerAccessSecret?: string | null; // optional — enables saved cards (card on file)
    signal?: AbortSignal; // optional — abort to cancel createCheckout (rejects CANCELLED)
    env?: Env; // 'test' | 'prod', default 'prod' (see Environments)
    hostOrigin?: string; // overrides the checkout origin (takes precedence over env)
    locale?: string; // e.g. 'en', 'zh'
    appearance?: Appearance; // initial theming (see Appearance types)
    paymentMethods?: PaymentMethodFilter; // hide/reorder the session's methods (not the Express wallet toggles)
    billingAddress?: AddressInfo; // host-collected billing address (see "Host-provided addresses")
    shippingAddress?: AddressInfo; // host-collected shipping address
}
```

| Field            | Type                 | Required | Notes                                                                 |
| ---------------- | -------------------- | -------- | --------------------------------------------------------------------- |
| `sessionId`      | `string`             | yes      | Created by your backend; cannot be replaced for the instance's life.  |
| `checkoutClientSecret` | `string`       | yes      | Per-session secret returned by `create-session` (for `embedded` sessions). Empty or non-string rejects with `INVALID_OPTIONS`. Pass it to the browser over an authenticated HTTPS response; never put it in a URL or write it to logs. |
| `customerAccessSecret` | `string \| null` | no    | Customer grant credential for card on file (saved cards), issued by your backend for an authenticated end user (for example `create-session` with a `customerId`). Set once; create a new checkout to change it. `null`, empty or blank means not provided, so the `create-session` value can be passed through as is. Any other non-string rejects with `INVALID_OPTIONS`. Held in runtime memory only; never put it in a URL or write it to logs. See [`CardOnFileOptions`](#cardonfileoptions). |
| `signal`         | `AbortSignal`        | no       | Cancels `createCheckout`. If it aborts before the instance resolves, the promise rejects with `CANCELLED` and the iframe and transport are torn down. An already-aborted signal rejects immediately without creating an iframe. |
| `env`            | `Env`                | no       | Selects the Sunbay checkout environment: `'test'` or `'prod'`. Defaults to `'prod'`, so the SDK connects to production when it is omitted. A sandbox API key still runs the flow in the sandbox whichever you choose. |
| `hostOrigin`     | `string`             | no       | Explicit checkout origin (no trailing slash); overrides `env`. Leave it unset unless Sunbay tells you to set it. |
| `locale`         | `string`             | no       | Falls back to the session's language, then `en`.                      |
| `appearance`     | `Appearance`         | no       | Serialized into each Element iframe `src` for a flash-free first frame. |
| `paymentMethods` | `PaymentMethodFilter` | no      | Hide and/or reorder methods using backend identifiers (see [`PaymentMethodFilter`](#paymentmethod--paymentmethodfilter)). Cannot enable methods the session disallowed. Unknown identifiers are ignored with a `warning` event. |

### Example

```ts
const checkout = await createCheckout({
    sessionId: 'sess_x',
    checkoutClientSecret: 'cs_x', // from create-session
    env: 'prod',
    locale: 'en',
    appearance: { colorScheme: 'light', variables: { colorPrimary: '#2266ee' } },
    paymentMethods: { hide: ['APPLE_PAY'], order: ['CARD', 'GOOGLE_PAY'] },
});
```

---

## `CheckoutInstance`

Constructed by `createCheckout`. Do not instantiate directly.

### Read-only properties

| Property       | Type                  | Description                                |
| -------------- | --------------------- | ------------------------------------------ |
| `checkoutId`   | `string`              | Unique client-side instance id.            |
| `runtimeId`    | `string`              | Negotiated runtime id from the handshake.  |
| `capabilities` | `readonly string[]`   | Capability set advertised by the runtime.  |

### `create(type, options?)`

```ts
create(type: ElementType, options?: ElementOptions): CheckoutElement;
```

Synchronously creates an Element handle (not yet mounted) and registers it in the
instance's mutual-exclusion registry. Rendering happens on `mount()`.

- **Throws** `INSTANCE_DESTROYED` if the instance is destroyed.
- **Throws** `ELEMENT_CONFLICT` on a mutual-exclusion conflict (see
  [Mutual-exclusion rules](./guide.md#mutual-exclusion-rules)).

### `confirm(opts?)`

```ts
confirm(opts?: ConfirmOptions): Promise<PaymentOutcome>;
```

Initiates a **card** payment confirmation. The SDK generates an `operationId`,
sends the `confirm` command to obtain an "accepted" acknowledgement, and the
returned Promise is fulfilled by a later `paymentResult` event carrying the same
`operationId`.

- Only one confirmation may be in progress at a time. Calling again while in
  progress **rejects** `CHECKOUT_BUSY`.
- **Rejects** `INSTANCE_DESTROYED` if the instance is destroyed.
- If the `confirm` command itself fails, the Promise rejects with that error and
  no `paymentResult` will arrive.
- Express wallet payments are **not** started via `confirm()` — they are driven
  by the wallet button's own click path.

```ts
type ConfirmOptions = {
    billingAddress?: AddressInfo;
    shippingAddress?: AddressInfo;
    customerName?: string;
    email?: string;
    returnUrl?: string;
    onOperation?: (operationId: string) => void; // SDK-only, never sent to the runtime
    resultTimeoutMs?: number; // SDK-only, per-call override of the result watchdog
};
```

(`ConfirmOptions` is `ConfirmReq` without the instance-generated `operationId`, plus the two
SDK-only options below.)

| Option            | Notes |
| ----------------- | ----- |
| `onOperation`     | Called synchronously with the generated `operationId`, before the `confirm` command is sent. Persist the id early so you can reconcile after a timeout or a page reload. |
| `resultTimeoutMs` | Per-call override of the result watchdog, in milliseconds. Default `120000` (120 s). Must be a positive finite number, otherwise the default applies. When it elapses without a terminal outcome, `confirm()` resolves `{ status: 'pending', operationId }`. This is not a failure. |

> `returnUrl` is the authentication-return target, not a success page. A full-page
> redirect destroys the JS context; the original `confirm()` Promise is not
> guaranteed to survive navigation. On return, re-initialize and query the server
> status.

### `getSession()`

```ts
getSession(): Promise<PublicSessionView>;
```

Fetches the latest session view and updates the local snapshot. **Rejects**
`INSTANCE_DESTROYED` if destroyed.

### `getPaymentMethods()`

```ts
getPaymentMethods(): PaymentMethodsView;
// PaymentMethodsView = { express: ExpressMethodView[]; regular: PublicPaymentMethod[] }
// ExpressMethodView  = PublicPaymentMethod & { available: boolean | undefined }
```

Synchronous. Splits the session's methods (already filtered by `paymentMethods`) from the local
snapshot, keeping their order. `express` holds the wallets (`APPLE_PAY`, `GOOGLE_PAY`); `regular`
holds every other method (card brands and other backend methods). Use it to decide what to render,
for example whether to show an "express" label.

`available` says whether the wallet can pay on this device. It is `undefined` until an
`expressCheckout` Element exists and has reported availability (from `elementReady`, then
`expressAvailabilityChange`). Read it again after the Element is ready. The snapshot follows
`getSession()` / `refresh()`. **Throws** `INSTANCE_DESTROYED` if destroyed.

### `refresh()`

```ts
refresh(): Promise<PublicSessionView>;
```

Reloads the server session (e.g. after your backend updates the order) and
updates the local snapshot. Does not auto-retry payment. **Rejects**
`INSTANCE_DESTROYED` if destroyed.

### `getPaymentStatus()`

```ts
getPaymentStatus(): Promise<GetPaymentStatusResp>;
// GetPaymentStatusResp = { txnStatus?: TxnStatus; sessionStatus?: SessionStatus; txnId?: string }
```

Returns a server payment-status snapshot verbatim (no transformation).
`txnStatus` is the latest transaction only and may be absent when the session is
`EXPIRED`. `sessionStatus` is the status of the session itself (see
[`SessionStatus`](#sessionstatus)). **Rejects** `INSTANCE_DESTROYED` if destroyed.
See [`TxnStatus`](#txnstatus).

> After the buyer has paid, the session is no longer payable. Prefer the `paymentResult`
> event and your backend's query-session over polling `getPaymentStatus()` from the page.

### `updateCheckout(patch)`

```ts
updateCheckout(patch: {
    locale?: string;
    appearance?: Appearance;
    billingAddress?: AddressInfo;
    shippingAddress?: AddressInfo;
}): Promise<void>;
```

Updates presentation (locale / appearance) and the host-provided addresses at runtime. Does **not**
change the session or the amount. Passing an address replaces the previous one (pass `{}` to clear it).
**Rejects** `INSTANCE_DESTROYED` if destroyed, and `CHECKOUT_BUSY` if an address is passed while a
payment is in progress.

#### Host-provided addresses

If your page already collected the billing and/or shipping address, pass it to `createCheckout` /
`updateCheckout` so Apple Pay and Google Pay do **not** ask the user again.

- **Complete** means: billing = `country`, `city`, `line1`, `postalCode`; shipping = those four plus a
  name (`firstName` + `lastName`, or `recipientName`) and `phone`. An incomplete address is treated as
  not provided (the wallet still asks) and a `warning` (`ADDRESS_INCOMPLETE`) is emitted.
- A complete address makes the wallet skip asking for that address and submits yours instead. It can
  only **reduce** what is asked: if the session does not require the address, yours is not submitted
  (wallet or card). If the wallet itself returns an address, the wallet's wins. When the wallet did not
  return a name, the shipping `recipientName` (or `firstName lastName`) is used.
- For card payments it is the default for `confirm()` (also only when the session requires that
  address). Priority per address:
  `confirm({ billingAddress | shippingAddress })` > the mounted Address Element's draft > the address
  passed here.
- **Address Element:** it is optional (use it only if you do not build your own address form). If an
  Address Element of that mode (billing / shipping) is mounted and has collected an address, the
  address passed here is **ignored** and a `warning` (`ADDRESS_ENTRY_IGNORED`) is emitted. For wallets,
  which must decide synchronously, the address passed here is ignored whenever an Address Element of
  that mode exists.
- Only the documented `AddressInfo` fields are accepted (strings only); anything else is dropped.

### `on(event, handler)` / `off(event, handler)`

```ts
on(event: EventName, handler: (payload: unknown) => void): void;
off(event: EventName, handler: (payload: unknown) => void): void;
```

Register / unregister a checkout-level event handler.

- `on()` returns `void` — it does **not** return an unsubscribe function. Keep a
  reference to the handler to pass to `off()`.
- `on()` throws `INSTANCE_DESTROYED` if the instance is destroyed; `off()` is
  always safe to call (even after destruction).
- Historical events are not replayed; subscribe before `confirm()`.

See [Events](#events) for payloads.

### `destroy()`

```ts
destroy(): void;
```

Idempotent. Releases all Elements, unbinds the internal `paymentResult` listener,
rejects any pending `confirm()` with `INSTANCE_DESTROYED`, sends the `destroy`
command, and destroys the transport. Any late `paymentResult` afterwards is
ignored. **Does not** cancel a backend order.

---

## `CheckoutElement`

Returned by `CheckoutInstance.create(...)`. Do not instantiate directly.

### Read-only properties

| Property    | Type                  | Description                                                     |
| ----------- | --------------------- | --------------------------------------------------------------- |
| `elementId` | `string`              | Unique Element id (used to pair commands/events).               |
| `type`      | `ElementType`         | The Element type.                                               |
| `mode`      | `string \| undefined` | For `address` Elements: `'billing'` / `'shipping'`.             |

### `mount(selectorOrEl)`

```ts
mount(selectorOrEl: string | HTMLElement): Promise<void>;
```

Inserts a visible iframe into the target container, sends `createElement`, and
resolves on the `elementReady` event.

- The target must resolve to **exactly one** element and must be **empty**;
  otherwise rejects `INVALID_OPTIONS`.
- Calling `mount()` on an already-mounted Element (`loading` / `ready`) rejects
  `ELEMENT_CONFLICT`.
- On load failure the node is removed and the Promise rejects (`loadError`
  payload error, or `INVALID_OPTIONS` / `RUNTIME_LOAD_FAILED`).
- If `unmount()` is called while the Element is loading, the Promise rejects with
  `CANCELLED` (a caller cancel, not a failure). `destroy()` while loading rejects
  with `INSTANCE_DESTROYED`.
- **Throws** `INSTANCE_DESTROYED` synchronously if the Element is destroyed.

The outer iframe's height tracks the content automatically; width stays `100%`.

### `unmount()`

```ts
unmount(): Promise<void>;
```

Sends `destroyElement` and removes the iframe, but **keeps the handle and its
configuration** so it can be remounted. Idempotent (a no-op if not mounted).
**Throws** `INSTANCE_DESTROYED` if destroyed. If a `mount()` is still loading, it
rejects with `CANCELLED` (a caller cancel, not a failure).

### `destroy()`

```ts
destroy(): void;
```

Idempotent. Removes the iframe, unbinds listeners, sets status to `destroyed`,
and frees its mutual-exclusion slot in the instance. Afterwards, any call other
than `destroy()` / `off()` throws `INSTANCE_DESTROYED`.

### `update(patch)`

```ts
update(patch: Partial<ElementOptions>): Promise<void>;
```

Sends `updateElement`. The hosted side rejects illegal fields wholesale (no
partial application); on success the local options are written back. **Throws**
`INSTANCE_DESTROYED` if destroyed.

### `getStatus()`

```ts
getStatus(): ElementStatus; // 'created' | 'loading' | 'ready' | 'destroyed' | 'loadError'
```

Returns a read-only status snapshot.

### `getAvailableWallets()`

```ts
getAvailableWallets(): AvailableWallets | undefined;
// AvailableWallets = { applePay: boolean; googlePay: boolean }
```

**`expressCheckout` only.** Returns the current wallet-availability snapshot
(initially from `elementReady`, then updated by `expressAvailabilityChange`).
Returns `undefined` for other types or before ready.

### `getState()`

```ts
getState(): ElementState | undefined;
// ElementState = { empty: boolean; complete: boolean; brand?: string; error?: CheckoutError }
```

**Input Elements only** (`card`, `cardNumber`, `cardExpiry`, `cardCvc`, `address`). Returns a copy of
the last `change` state, tracked from construction, so it is correct even if you subscribe to `change`
late (events are not replayed; browser autofill can fire before your handler exists). Starts as
`{ empty: true, complete: false }`. Never contains values. Returns `undefined` for `expressCheckout`.
Still readable after `destroy()`. Use it to set the initial state of your Pay button.

### `on(event, handler)` / `off(event, handler)`

Same semantics as the instance methods. `on()` throws `INSTANCE_DESTROYED` if
destroyed; `off()` is always safe. See [Events](#events).

### `focus()` / `blur()` / `clear()`

```ts
focus?(): Promise<void>;
blur?(): Promise<void>;
clear?(): Promise<void>;
```

**Input-type Elements only** (`card`, `cardNumber`, `cardExpiry`, `cardCvc`,
`address`). These methods are **absent** (`undefined`) on `expressCheckout`
Elements. Each throws `INSTANCE_DESTROYED` if the Element is destroyed.

---

## Element types & options

```ts
type ElementType =
    | 'card'
    | 'cardNumber'
    | 'cardExpiry'
    | 'cardCvc'
    | 'address'
    | 'expressCheckout';
```

```ts
type ElementOptions =
    | CardElementOptions
    | CardFieldElementOptions
    | AddressElementOptions
    | ExpressCheckoutElementOptions;
```

### `CardElementOptions` (`card`)

```ts
interface CardElementOptions {
    cardOnFile?: CardOnFileOptions;
    showBillingAddress?: boolean;
    showShippingAddress?: boolean;
    showPostalCode?: boolean;
    appearance?: Appearance;
}
```

`show*` flags default to following the session's `collect*` flags; an explicit
`false` only hides the UI and does not relax the backend requirement.

#### `CardOnFileOptions`

```ts
interface CardOnFileOptions {
    enabled?: boolean;       // default true; host switch, can only turn card on file off
    saveByDefault?: boolean; // default false; whether "save this card" starts ticked
}
```

Card on file (saved cards) is in effect only when all three hold: the session allows it
(`allowSaveCard: true` and a `customerId` at `create-session`), `cardOnFile.enabled` is not `false`, and
`customerAccessSecret` was passed to `createCheckout`. Otherwise the `card` Element behaves as before.
The options are fixed at creation: the `card` Element does not support `update()`, so recreate it to
change them. `confirm()` is unchanged. The `change` event reports the selection through `cardSource`
and `savePaymentMethod` (see [Element-level events](#element-level-events)).

### `CardFieldElementOptions` (`cardNumber` / `cardExpiry` / `cardCvc`)

```ts
interface CardFieldElementOptions {
    appearance?: Appearance;
}
```

### `AddressElementOptions` (`address`)

```ts
interface AddressElementOptions {
    mode: 'billing' | 'shipping'; // required; immutable after creation
    style?: 'full' | 'simple'; // default 'full'; immutable after creation
    appearance?: Appearance;
}
```

- `style: 'full'` (default) renders the country-specific full address form.
- `style: 'simple'` renders only country, address line 1 and postal code. A shipping form also
  asks for the recipient's first and last name. Use it when the backend accepts a short
  address (for example a coffee order with a billing address).
- `style` cannot be changed with `update()`; destroy and recreate the Element instead. Unknown
  values fall back to `'full'`.
- Apple Pay / Google Pay are not affected: they collect the address in the wallet sheet.

### `ExpressCheckoutElementOptions` (`expressCheckout`)

```ts
interface ExpressCheckoutElementOptions {
    paymentMethods?: {
        applePay?: boolean | ApplePayOptions;
        googlePay?: boolean | GooglePayOptions;
    };
    layout?: { maxColumns?: number };
    buttonHeight?: number; // px; hosted side clamps to [30, 64]; default 40
}

interface ApplePayOptions {
    buttonTheme?: 'black' | 'white' | 'white-outline';
    buttonType?:
        | 'plain' | 'buy' | 'donate' | 'check-out' | 'book' | 'subscribe'
        | 'reload' | 'add-money' | 'top-up' | 'order' | 'rent' | 'support'
        | 'contribute' | 'tip';
}

interface GooglePayOptions {
    buttonTheme?: 'black' | 'white' | 'default';
    buttonType?:
        | 'buy' | 'plain' | 'checkout' | 'pay' | 'donate' | 'book'
        | 'order' | 'subscribe';
}
```

Per-wallet toggle semantics:

- `false` → force-hide that wallet.
- `true` or omitted → auto-show (session allows ∩ environment available); theme
  follows the current color scheme.
- object form → auto-show and apply the fine-grained options.

Only the display options documented here are accepted (`paymentMethods.applePay|googlePay`,
`layout.maxColumns`, `buttonHeight`). Any other key, or a `buttonTheme` / `buttonType` outside the
official values, is ignored and reported via a `warning` event (`code: 'EXPRESS_OPTION_IGNORED'`).
Wallet payment parameters (merchant id, networks, gateway, …) come only from the backend session
and cannot be overridden from the SDK.

---

## Appearance types

```ts
interface Appearance {
    variables?: AppearanceVariables;
    rules?: Partial<Record<AppearanceRuleTarget, AppearanceRuleStyle>>;
    colorScheme?: 'light' | 'dark' | 'auto';
}
```

The SDK defaults `colorScheme` to `'light'` when omitted; `'auto'` follows the
host/system preference.

### `AppearanceVariables`

| Variable          | Maps to                      | Value         |
| ----------------- | ---------------------------- | ------------- |
| `colorPrimary`    | primary (also drives ring)   | color string  |
| `colorBackground` | background / card / popover  | color string  |
| `colorText`       | foreground                   | color string  |
| `colorBorder`     | border / input               | color string  |
| `colorDanger`     | destructive                  | color string  |
| `borderRadius`    | radius                       | length string |
| `fontFamily`      | `:root` font-family          | string        |

All optional. Values enter `<style>` only after hosted-side whitelist
validation. Property names are camelCase; the hosted side converts to kebab-case.

### `AppearanceRuleTarget`

```ts
type AppearanceRuleTarget =
    | 'input'
    | 'input:focus'
    | 'input:invalid'
    | 'label'
    | 'error'
    | 'cardBrand'
    | 'cvvIcon';

type AppearanceRuleStyle = Record<string, string>; // CSS property → value
```

You supply **semantic keys** (not raw selectors). Both property names and values
are whitelist-validated by the hosted side; non-whitelisted entries are
discarded. Arbitrary CSS/HTML is not allowed.

---

## Session & payment types

### `PublicSessionView`

```ts
interface PublicSessionView {
    sessionId: string;
    sessionType: string;
    currency: string;
    totalAmount: number;
    productList: PublicProductLine[];
    taxAmount: number;
    productAmount: number;
    description: string;
    expiresAt: string;
    collectBillingAddress: boolean;
    collectShippingAddress: boolean;
    paymentMethods: PublicPaymentMethod[];
    merchantName: string;
    merchantLogoUrl: string;
    merchantReturnUrl?: string;
}

interface PublicProductLine {
    amount: number;
    name: string;
    num: string;
}

interface PublicPaymentMethod {
    method: string;
    type: string;
    name: string;
    logoUrl: string;
}

interface ExpressMethodView extends PublicPaymentMethod {
    available: boolean | undefined; // undefined until an expressCheckout Element reports it
}

interface PaymentMethodsView {
    express: ExpressMethodView[]; // APPLE_PAY, GOOGLE_PAY offered by the session
    regular: PublicPaymentMethod[]; // card brands and other methods
}

interface ElementState {
    empty: boolean;
    complete: boolean;
    brand?: string;
    error?: CheckoutError;
}
```

The public view intentionally excludes sensitive/internal fields (such as
`rsaPublicKey`).

### `PaymentMethod` & `PaymentMethodFilter`

```ts
// Backend uppercase enum (open union): 'CARD' | 'GOOGLE_PAY' | 'APPLE_PAY' | (string & {})
type PaymentMethod = string;

interface PaymentMethodFilter {
    hide?: string[]; // identifiers to hide
    order?: string[]; // display order (identifiers)
}
```

**Identifiers** use the backend values, matched **case-sensitively** — first against the
logical key, then against the raw method:

| Identifier                 | Matches                                                      |
| -------------------------- | ------------------------------------------------------------ |
| `CARD`                     | **All** card brands (VISA, MASTERCARD, AMEX, …)              |
| `APPLE_PAY`, `GOOGLE_PAY`  | That wallet                                                  |
| A raw method, e.g. `AMEX`  | Only that card brand (hide / order a single brand)           |
| Other backend methods      | Same rule: use the backend `method` value                    |

`order` lists the identifiers that come first; unlisted methods keep their original order after
them. **Where `order` is visible:** the page layout is yours, so `order` only changes (1) the order
of `session.paymentMethods` returned to you and (2) the order of the card brand icons inside the
card Element. It does **not** reorder the Express wallet buttons — Apple Pay is always rendered
before Google Pay. Legacy lower-case names (`card`, `applePay`, `googlePay`) are **not** recognized.

The filter is subtractive/reordering only — it cannot enable methods the session did not allow.
It is applied everywhere the methods are used: the `session.paymentMethods` returned by
`createCheckout` / `getSession()` / `refresh()`, the Express wallet buttons, and the card brand icons.

An identifier that matches nothing (unknown, or not offered to this user/merchant) is **ignored** —
it never makes `createCheckout` / `getSession()` / `refresh()` fail. A `warning` event
(`code: 'PAYMENT_METHOD_FILTER_IGNORED'`) is emitted once per identifier and a `console.warn` is logged.
Warnings raised while `createCheckout` itself runs (before you have an instance) are delivered to the
**first** `checkout.on('warning', …)` listener you register, asynchronously, exactly once.

> **Not the same as the Express option.** `createCheckout({ paymentMethods })` filters the
> session's methods. `expressCheckout`'s `paymentMethods: { applePay, googlePay }` toggles/styles
> the wallet buttons of that Element. They are independent.
>
> The filter is set once at `createCheckout` and cannot be updated afterwards.

### `WarningEvent` & warning codes

```ts
interface WarningEvent {
    code: WarningCode; // one of WARNING_CODES
    ignored: string[]; // ignored identifiers / option paths
    reason: string;
}
```

**Warning code registry (cross-platform).** The codes live in one place — `WARNING_CODES` in
`@sunbay/checkout-sdk-protocol` — and are shared by the Web, iOS and Android SDKs. A platform that
needs a new code adds it to `WARNING_CODES` and to this table; do not invent platform-local codes.

| Code                             | Meaning                                                                        | `ignored` contains        |
| -------------------------------- | ------------------------------------------------------------------------------ | ------------------------- |
| `PAYMENT_METHOD_FILTER_IGNORED`  | A `paymentMethods` filter identifier matched nothing (or `hide`/`order` was not an array). | The identifiers (`hide` / `order` for a bad container) |
| `EXPRESS_OPTION_IGNORED`         | An `expressCheckout` option was not whitelisted or had an invalid value.        | Option paths, e.g. `paymentMethods.applePay.buttonType` |
| `ADDRESS_INCOMPLETE`             | A host-provided `billingAddress` / `shippingAddress` was incomplete, so it was treated as not provided. | `billingAddress` / `shippingAddress` |
| `ADDRESS_ENTRY_IGNORED`          | A host-provided address was ignored because our Address Element owns that mode. | `billingAddress` / `shippingAddress` |
| `WALLET_PARAMS_INVALID`          | The wallet's payment parameters delivered by the session (`ewalletParam`) are missing required fields or invalid, so that wallet is **not offered** (the rest of checkout keeps working). Raised by the native SDKs; the Web runtime currently only logs this and does not emit the event. | The wallet and the missing / invalid parameter names, e.g. `APPLE_PAY:merchantIdentifier` |

Warnings are non-fatal, de-duplicated per `code + identifier`, and never change a payment outcome.
`WALLET_PARAMS_INVALID` is informational: the wallet parameters come from your backend session, so it
cannot be fixed through SDK options.

### `AddressInfo`

```ts
interface AddressInfo {
    country: string;
    state?: string;
    city: string;
    line1: string;
    line2?: string;
    postalCode: string;
    district?: string;
    firstName?: string;
    lastName?: string;
    recipientName?: string;
    phone?: string;
}
```

### `SessionStatus`

```ts
type SessionStatus = 'ACTIVE' | 'COMPLETED' | 'INACTIVE' | 'EXPIRED' | (string & {});
```

A session can hold several payment attempts; `txnStatus` only describes the latest one.

| Value       | Meaning                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------- |
| `ACTIVE`    | Payable. Stays `ACTIVE` after failed attempts, so the buyer can retry.                   |
| `COMPLETED` | Multi-attempt: paid successfully. Single-attempt (deprecated v1 only): the transaction reached `S` or `F`.    |
| `INACTIVE`  | The order was closed or already paid.                                                    |
| `EXPIRED`   | Expired, invalidated by the merchant, or no longer known. **Not** proof that nothing was paid. |

Sessions created through the v2 `create-session` endpoint are always multi-attempt, and the
request takes no `transactionRequestId`. The single-pay mode (a `transactionRequestId` makes the
session payable once) exists only on the deprecated v1 endpoint.

### `TxnStatus`

```ts
type TxnStatus = 'I' | 'S' | 'F' | 'R';
```

| Value | Meaning                               | Terminal? |
| ----- | ------------------------------------- | --------- |
| `I`   | unpaid / created                      | no        |
| `S`   | succeeded                             | yes       |
| `F`   | failed                                | yes       |
| `R`   | requires redirect / processing        | no        |

---

## Payment outcomes

```ts
type PaymentOutcome =
    | { status: 'succeeded'; operationId: string; txnId: string }
    | { status: 'failed'; operationId: string; txnId?: string; error: CheckoutError }
    | { status: 'canceled'; operationId: string }
    | { status: 'pending'; operationId: string; txnId?: string };
```

| Status      | Terminal? | Meaning                                                                 |
| ----------- | --------- | ----------------------------------------------------------------------- |
| `succeeded` | yes       | Payment succeeded; `txnId` is the transaction id.                       |
| `failed`    | yes       | Explicit failure / decline; see `error`.                                |
| `canceled`  | yes       | The user canceled the current interaction — **not** an order cancel.    |
| `pending`   | **no**    | Result not yet known. Do not re-charge; poll `getPaymentStatus()` / await a later `paymentResult`. |

`operationId` identifies one client interaction and is distinct from the server
`txnId`. Consumers must **not** accept only the first result for an operation —
`pending` is not terminal.

`failed` is terminal for that attempt, **not** for the session. On a multi-attempt session
the buyer can call `confirm()` again (a new `operationId`), so one session can emit several
`paymentResult` events. De-duplicate by `operationId` and treat the first `succeeded` as final.
Calling `confirm()` after the session is completed, closed or expired is rejected by the
backend (error `backendCode` `C10`, `C11` or `C30`).

---

## Events

Register with `on(event, handler)` / remove with `off(event, handler)`.
Historical events are not replayed. `on()` returns `void`.

```ts
type EventName =
    | 'ready'
    | 'change'
    | 'focus'
    | 'blur'
    | 'loadError'
    | 'elementReady'
    | 'expressAvailabilityChange'
    | 'paymentStateChange'
    | 'paymentResult'
    | 'error'
    | 'warning';
```

### Element-level events

| Event          | Payload                                                             | Notes                                                    |
| -------------- | ------------------------------------------------------------------- | -------------------------------------------------------- |
| `ready`        | `{ elementId }`                                                     | Fired once per successful mount.                         |
| `elementReady` | `{ elementId; availableWallets? }`                                  | `availableWallets` only for `expressCheckout`.           |
| `change`       | `{ elementId; empty; complete; error?; brand?; cardSource?; savePaymentMethod? }` | `brand` only on the card-number field. `cardSource` (`'new' \| 'saved'`) and `savePaymentMethod` ("save this card" ticked) only on the `card` Element with card on file in effect. With `'saved'`, `complete` is `true`. With `'new'`, `complete` is `false`: the new-card form is validated by `confirm()`. Never identifies which saved card, never a card value. |
| `focus`        | `{ elementId }`                                                     | No input value.                                          |
| `blur`         | `{ elementId }`                                                     | No input value.                                          |
| `loadError`    | `{ elementId; error: CheckoutError }`                              | Same error id as the corresponding `mount()` rejection.  |

### Express event

| Event                       | Payload                        | Notes                                |
| --------------------------- | ------------------------------ | ------------------------------------ |
| `expressAvailabilityChange` | `{ availableWallets }`         | `expressCheckout` only. No elementId. |

```ts
interface AvailableWallets {
    applePay: boolean;
    googlePay: boolean;
}
```

Events carry changes only. Read the current value with `Element.getState()` (inputs),
`Element.getAvailableWallets()` (express) or `CheckoutInstance.getPaymentMethods()` (method split).

### Checkout-level events

| Event                | Payload                                              | Notes                                                        |
| -------------------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| `paymentStateChange` | `{ operationId; method; state; action? }`            | Intermediate/process info only.                              |
| `paymentResult`      | `{ operationId; method; outcome: PaymentOutcome }`   | Covers card and express. Fulfills the matching `confirm()`.  |
| `error`              | `{ operationId?; error: CheckoutError; method?; stage? }` | Async proactive-flow error (e.g. a wallet failure).          |
| `warning`            | `{ code; ignored: string[]; reason: string }`        | Non-fatal: merchant input was ignored (see `WarningEvent`).  |

```ts
interface PaymentAction {
    type: 'qrCode' | 'redirect' | 'showContent';
    redirectUrl?: string;
    qrData?: string;
    content?: string;
}
```

---

## Error codes

All errors are `CheckoutError` objects:

```ts
interface CheckoutError {
    code: string;
    message: string;
    category: 'configuration' | 'validation' | 'network' | 'runtime' | 'payment';
    errorId: string;
    elementId?: string;
    field?: string;
    traceId?: string;
    providerCode?: string;       // sanitized wallet-provider error name or code, if any
    paymentStateKnown?: boolean; // false: the outcome is unknown, do NOT blindly retry
}
```

`paymentStateKnown: false` means the payment outcome is unknown. Reconcile with `getPaymentStatus()`
before any retry.

The `ErrorCode` constant provides the string codes:

```ts
import { ErrorCode } from '@sunbay/checkout-sdk-js';
ErrorCode.VALIDATION_ERROR; // 'VALIDATION_ERROR'
```

| Code                     | Raised when                                                                       | Thrown / Rejected |
| ------------------------ | --------------------------------------------------------------------------------- | ----------------- |
| `INVALID_OPTIONS`        | `mount()` target not found/unique or not empty; invalid options.                  | reject            |
| `ELEMENT_CONFLICT`       | Mutual-exclusion conflict on `create()`, or `mount()` called twice.               | throw / reject    |
| `INSTANCE_DESTROYED`     | Using an instance/Element after `destroy()`, or a pending `confirm()` on destroy. | throw / reject    |
| `CHECKOUT_BUSY`          | `confirm()` called while a confirmation is already in progress.                   | reject            |
| `VALIDATION_ERROR`       | Card validation failed during `confirm()`.                                        | reject            |
| `SESSION_LOAD_FAILED`    | The session could not be loaded during `initialize`, or it is no longer payable (completed, closed or expired; the message carries the status). | reject            |
| `RUNTIME_LOAD_FAILED`    | Handshake timed out, or the main iframe / element failed to load.                 | reject            |
| `PROTOCOL_UNSUPPORTED`   | No common protocol major version between SDK and runtime.                         | reject            |
| `REQUEST_TIMEOUT`        | A protocol command timed out.                                                     | reject            |
| `PAYMENT_FLOW_ERROR`     | An error in the payment flow (surfaced via a failed outcome or the `error` event). | — / event        |
| `UNSUPPORTED_CAPABILITY` | An explicitly requested capability is not supported by the runtime.               | reject            |
| `CANCELLED`              | The operation was cancelled by the caller (abort signal or unmount), not a failure. | reject          |

> There is intentionally no generic `retryable` boolean. Use the specific `code`
> to decide recovery, and never re-charge on a `pending` outcome. `message` is for
> display; `code` is for program logic.

`ErrorCodeValue` is the string-literal union of all `ErrorCode` values.

---

## Environments & timeouts

### `Env`

```ts
type Env = 'test' | 'prod';
```

| `env` | Checkout origin |
| ----- | --------------- |
| `prod` (default) | `https://checkout.sunbay.us` |
| `test` | `https://checkout.sunbay-uat.us` |

When `env` is omitted the SDK connects to production. `hostOrigin` overrides the origin and takes
precedence over `env`; leave it unset unless Sunbay tells you to set it. If your site restricts frames
or scripts (CSP), allow the origin you use.

Whether a payment is a sandbox payment is decided by the API key your backend used to create the
session. A sandbox API key always runs in the single, shared sandbox, whichever `env` you choose.

### Timeouts

The transport uses these default timeouts (configurable internally, not part of
the public API):

| Phase                   | Default |
| ----------------------- | ------- |
| Regular command         | 10 s    |
| `initialize`            | 30 s    |
| Handshake (`hello`)     | 15 s    |

These are transport/runtime policies, **not** payment deadlines. A payment that
is still waiting resolves to `pending` and should be reconciled via
`getPaymentStatus()`; a command timeout must never trigger an automatic
re-`confirm()`.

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

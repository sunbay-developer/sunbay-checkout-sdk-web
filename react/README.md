# @sunbay/checkout-sdk-react

React bindings for the Sunbay Checkout Web SDK. Payment fields render inside Sunbay-hosted
iframes, so card data never touches your page (PCI scope stays out of your integration). This
package wraps [`@sunbay/checkout-sdk-js`](https://github.com/sunbay-developer/sunbay-checkout-sdk-web/blob/main/js/README.md) in a provider, Element components and
hooks.

## Install

```bash
npm i @sunbay/checkout-sdk-react
```

- `react` and `react-dom`: `>=16.9.0 <20.0.0` (tested on 16.14, 17, 18 and 19).
- `@sunbay/checkout-sdk-js` is a peer dependency. npm 7+ and pnpm 8+ install it automatically. With
  npm 6 or yarn 1, which do not install peer dependencies, run
  `npm i @sunbay/checkout-sdk-js` (or `yarn add @sunbay/checkout-sdk-js`) as well. The js package
  brings `@sunbay/checkout-sdk-protocol` with it.
- This package, the js package and the protocol package share one lockstep version number. Keep
  them on the same version.
- The bundle starts with `"use client"` and uses the classic JSX runtime, so it works with every
  supported React version without extra compiler settings.

## 5-minute example

The snippets in this README are minimal sketches. Replace the markup, loading states and error
handling with your own UI code.

1. **Server:** create the checkout session with `sessionType: 'embedded'` using your API key, and
   return `sessionId` and `checkoutClientSecret` to the browser over an authenticated HTTPS
   response. Never put the secret in a URL or in logs. A sandbox API key runs the whole flow in the
   sandbox, and the SDK needs no extra setting for it. The SDK connects to the production checkout
   by default. A session is valid for 30 minutes, and a new
   session for the same order needs a new `referenceOrderId`. Pass `notifyUrl` to receive the
   final result as a `checkout.session.result` webhook, and fulfil the order from it.
2. **Client:** wrap your payment UI in `CheckoutProvider`, render a card Element, and confirm with
   `useConfirm`.

```tsx
import { CardElement, CheckoutProvider, useConfirm } from '@sunbay/checkout-sdk-react';
import type { CheckoutError } from '@sunbay/checkout-sdk-react';

function PayButton() {
    const { confirm, isConfirming } = useConfirm();

    async function onPay() {
        try {
            const outcome = await confirm();
            if (outcome.status === 'succeeded') {
                // Show the success page.
            } else if (outcome.status === 'pending') {
                showProcessing();
            }
        } catch (e) {
            showError(e as CheckoutError);
        }
    }

    return (
        <button type="button" disabled={isConfirming} onClick={onPay}>
            Pay
        </button>
    );
}

export function CheckoutPage(props: { sessionId: string; checkoutClientSecret: string }) {
    return (
        <CheckoutProvider
            options={{
                sessionId: props.sessionId,
                checkoutClientSecret: props.checkoutClientSecret,
            }}
            onError={(e) => console.error(e.code)}
        >
            <CardElement onChange={(e) => console.log(e)} onLoadError={(e) => console.error(e.code)} />
            <PayButton />
        </CheckoutProvider>
    );
}
```

Split fields instead of the combined `CardElement`:

```tsx
<>
    <CardNumberElement />
    <CardExpiryElement />
    <CardCvcElement />
</>
```

### `pending` is an outcome, not an error

`confirm()` resolves with `outcome.status` of `succeeded`, `failed`, `canceled` or `pending`.
`pending` means the SDK could not learn the final state in time (for example a network failure
after submit). The buyer may already have paid, so do not let them pay again. Show a "processing"
state and rely on the `paymentResult` event or your backend's session query for the final result.
`useConfirm().outcome` also holds `pending`, and `error` stays `null` for it.

### Cancellation and Strict Mode

`CheckoutProvider` aborts an in-flight `createCheckout` through the js `signal` option when it
unmounts or when the identity options change. React 18 Strict Mode runs effects twice in
development, so the first creation is cancelled (`CANCELLED`) and silently replaced. `onError`
never receives `CANCELLED`, and no iframe is left behind.

## Common configuration

Provider options change at runtime as described in
[docs/api.md](https://github.com/sunbay-developer/sunbay-checkout-sdk-web/blob/main/react/docs/api.md#checkoutprovider).

```tsx
<CheckoutProvider
    options={{
        sessionId,
        checkoutClientSecret,
        locale: 'en',
        appearance: {
            colorScheme: 'light',
            variables: { colorPrimary: '#2266ee', borderRadius: '8px' },
        },
        // Creation time only. Hide Apple Pay and put cards first.
        paymentMethods: { hide: ['APPLE_PAY'], order: ['CARD', 'GOOGLE_PAY'] },
        // Addresses you already collected. Wallets skip asking for a complete address.
        billingAddress: { country: 'US', city: 'San Francisco', line1: '1 Market St', postalCode: '94105' },
    }}
    onWarning={(w) => console.warn(w.code, w.ignored, w.reason)}
>
    {/* ... */}
</CheckoutProvider>
```

### Saved cards

Create the session with `allowSaveCard: true` and a `customerId`, which only works for `embedded`
and `sdk` sessions. The response then carries `customerAccessSecret`. Pass it to the Provider.
`cardOnFile` is fixed at creation, so changing it recreates the Element and clears what the
buyer typed.

```tsx
<CheckoutProvider options={{ sessionId, checkoutClientSecret, customerAccessSecret }}>
    <CardElement options={{ cardOnFile: { enabled: true, saveByDefault: false } }} />
</CheckoutProvider>
```

### Keep the `operationId` early

`useConfirm().confirm` accepts the same options as `checkout.confirm`. `onOperation` runs before
the request is sent, so you can store the id and reconcile after a timeout or a reload.

```tsx
await confirm({ onOperation: (operationId) => sessionStorage.setItem('op', operationId) });
```

## Express wallets (Apple Pay / Google Pay)

A wallet button click has no Promise, so listen to both `paymentResult` and `error`. Some
failures emit both events with the same `operationId`, so de-duplicate by `operationId` (the
same semantics as the [js README](https://github.com/sunbay-developer/sunbay-checkout-sdk-web/blob/main/js/README.md#express-wallets)).

```tsx
function ExpressWallets() {
    const seen = useRef(new Set<string>());

    useCheckoutEvent('paymentResult', (e) => {
        if (seen.current.has(e.operationId)) return;
        seen.current.add(e.operationId);
        showOutcome(e.outcome);
    });
    useCheckoutEvent('error', (e) => {
        if (e.operationId && seen.current.has(e.operationId)) return; // already handled
        reportError(e.error, e.method, e.stage);
    });

    return (
        <ExpressCheckoutElement
            options={{ buttonHeight: 44, paymentMethods: { applePay: true, googlePay: true } }}
            onAvailabilityChange={(w) => console.log(w)}
        />
    );
}
```

Render `ExpressWallets` inside `CheckoutProvider`. `useCheckoutEvent` always calls the latest
handler, and changing the handler does not resubscribe.

### Validating Apple Pay with your own certificate

Pass `onMerchantValidation` under `paymentMethods.applePay` to validate the Apple Pay merchant with
your own certificate. See "Apple Pay merchant validation by the merchant" in the
`@sunbay/checkout-sdk-js` README for the contract and the server-side `validationUrl` check.

```tsx
<ExpressCheckoutElement
    options={{
        paymentMethods: {
            applePay: {
                merchantIdentifier: 'merchant.com.example',
                onMerchantValidation: async ({ validationUrl }) => ({
                    session: await validateOnMyServer(validationUrl),
                }),
            },
        },
    }}
/>
```

An inline callback is fine: the component keeps one stable function for the SDK and always calls
the latest one. Adding or removing the callback, or changing `merchantIdentifier`, recreates the Element; neither is
sent through `update`.

## Next.js (App Router)

The package bundle already starts with `"use client"`, so you can import it from a Server
Component file and render the components directly. Hooks and event handlers still need a Client
Component of your own (add `"use client"` to that file). Create the session in a Server Component
or Route Handler, and pass `sessionId` and `checkoutClientSecret` to the client component as props.

Function props (`onError`, `onWarning`, `onReady`, `onChange`, `onLoadError`, ...) cannot be passed
from a Server Component: React only serializes plain data across the server/client boundary. Render
`CheckoutProvider` and the Elements inside your own Client Component and define the callbacks
there.

## Stripe concept mapping

| Stripe (`@stripe/react-stripe-js`) | This package |
| --- | --- |
| `Elements` (with `stripe` and `clientSecret`) | `CheckoutProvider` (with `options`) |
| `useStripe()` / `useElements()` | `useCheckout()` returns `{ checkout, status, error }` |
| `stripe.confirmPayment(...)` | `useConfirm().confirm()` or `checkout.confirm()` |
| `CardElement` | `CardElement` |
| `CardNumberElement`, `CardExpiryElement`, `CardCvcElement` | Same names |
| `AddressElement` | `AddressElement` (`options.mode` is required) |
| `ExpressCheckoutElement` | `ExpressCheckoutElement` |
| `onReady`, `onChange`, `onFocus`, `onBlur`, `onLoadError` | Same prop names on every Element |
| `elements.getElement(...)` | `ref` on the Element component (a `CheckoutElement`) |

Differences: you do not fetch card data or tokens (card data never reaches your page), the
session is created on your server with an `embedded` session type, and `confirm()` can resolve
with `pending`.

## More

Every export, the js to react capability table, updatable options and error mapping are in
[docs/api.md](https://github.com/sunbay-developer/sunbay-checkout-sdk-web/blob/main/react/docs/api.md).

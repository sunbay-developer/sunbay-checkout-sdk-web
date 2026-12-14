# Sunbay Checkout Web SDK

Embed Sunbay's payment experience in your web page. Card fields and Apple Pay / Google Pay
buttons render inside secure, **Sunbay-hosted iframes**, so card data is entered, encrypted and
sent within Sunbay's domain and **never touches your page**. This keeps your integration out of
PCI card-data scope while you stay in control of layout, theming and the checkout flow.

## Packages

Install the package that matches your front end. You do not need to install the protocol package
yourself.

| Use it for | Package | Docs |
| --- | --- | --- |
| Any web page or framework | [`@sunbay/checkout-sdk-js`](https://www.npmjs.com/package/@sunbay/checkout-sdk-js) | [JS SDK guide](./js/README.md) |
| React (16.9 to 19) and Next.js | [`@sunbay/checkout-sdk-react`](https://www.npmjs.com/package/@sunbay/checkout-sdk-react) | [React guide](./react/README.md) |
| Types shared by both | [`@sunbay/checkout-sdk-protocol`](https://www.npmjs.com/package/@sunbay/checkout-sdk-protocol) | Installed automatically |

`@sunbay/checkout-sdk-react` is a thin layer over the JS SDK. It adds a provider, Element
components and hooks, and it needs `@sunbay/checkout-sdk-js` as a peer dependency.

## Quick start

1. **On your server**, create a checkout session with `sessionType: 'embedded'` and your API key
   (see the [Create checkout session API](https://docs.sunbay.us/en/refspec/transactions/online/create-session)).
   Return `sessionId` and `checkoutClientSecret` to the browser over an authenticated HTTPS
   response. Never put the secret in a URL or in logs. A sandbox API key runs the whole flow in
   the sandbox, and the SDK needs no extra setting for it. The SDK connects to the production
   checkout by default.
2. **In the browser**, create the checkout and mount the payment fields.

### JavaScript

```bash
npm install @sunbay/checkout-sdk-js
```

```ts
import { createCheckout } from '@sunbay/checkout-sdk-js';

const checkout = await createCheckout({ sessionId, checkoutClientSecret });

await checkout.create('cardNumber').mount('#card-number');
await checkout.create('cardExpiry').mount('#card-expiry');
await checkout.create('cardCvc').mount('#card-cvc');

const outcome = await checkout.confirm();
```

### React

```bash
npm install @sunbay/checkout-sdk-react @sunbay/checkout-sdk-js
```

```tsx
import { CardElement, CheckoutProvider, useConfirm } from '@sunbay/checkout-sdk-react';

function PayButton() {
    const { confirm, isConfirming } = useConfirm();

    async function onPay() {
        try {
            const outcome = await confirm();
            // outcome.status: 'succeeded' | 'failed' | 'canceled' | 'pending'
        } catch (error) {
            // Show the error to the buyer.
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
        >
            <CardElement />
            <PayButton />
        </CheckoutProvider>
    );
}
```

`confirm()` can resolve with `pending`, which means the final result is not known yet. The buyer
may already have paid, so do not let them pay again. Fulfil the order from the webhook or a
session query, not from the browser result alone. Both guides explain this in detail.

## Documentation

| | JS SDK | React |
| --- | --- | --- |
| Guide and quick start | [js/README.md](./js/README.md) | [react/README.md](./react/README.md) |
| API reference | [js/docs/api/api.md](./js/docs/api/api.md) | [react/docs/api.md](./react/docs/api.md) |
| Integration guide (examples, theming, errors) | [js/docs/api/guide.md](./js/docs/api/guide.md) | [react/README.md](./react/README.md) |
| Changelog | [js/CHANGELOG.md](./js/CHANGELOG.md) | [react/CHANGELOG.md](./react/CHANGELOG.md) |

## Security

- Card numbers, expiry dates and security codes are entered only inside Sunbay-hosted iframes.
  The SDK, its messages and its events never carry card values.
- Your server creates the session with your API key. The browser only receives the session ID and
  the session's client secret. Keep your API key on the server.
- Compatibility between the SDK and Sunbay's hosted checkout is checked at runtime by a protocol
  version, not by the npm version number.

## Versioning

The three packages are released together and always share one version number. Install the same
version of `@sunbay/checkout-sdk-js` and `@sunbay/checkout-sdk-react`, so a given version of
`@sunbay/checkout-sdk-react` always pairs with the matching `@sunbay/checkout-sdk-js`.

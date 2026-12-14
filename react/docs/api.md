# @sunbay/checkout-sdk-react API reference

Terms follow [`js/docs/api/api.md`](../../js/docs/api/api.md). Types come from
`@sunbay/checkout-sdk-js` and are re-exported from this package, so you can import everything
from `@sunbay/checkout-sdk-react`.

Supported React: `>=16.9.0 <20.0.0`, tested on 16.14, 17, 18 and 19. The bundle starts with
`"use client"` and uses the classic JSX runtime.

## `CheckoutProvider`

```ts
function CheckoutProvider(props: CheckoutProviderProps): ReactElement;

// Everything `createCheckout` takes except `signal`.
type CheckoutProviderOptions = Omit<CreateCheckoutOptions, 'signal'>;

interface CheckoutProviderProps {
    options: CheckoutProviderOptions;
    onError?: (error: CheckoutError) => void;
    onWarning?: (warning: WarningEvent) => void;
    children?: ReactNode;
}
```

Creates one checkout instance for `options` and shares it with the tree below. The Provider owns
the `signal` (an `AbortController` per creation), so `signal` is not an option here. It calls
`destroy()` on the instance when it unmounts.

**Options.** Same fields as `createCheckout` (see [`api.md`](../../js/docs/api/api.md#createcheckoutoptions)), without `signal`:

| Option | Required | Kind | Notes |
| --- | --- | --- | --- |
| `sessionId` | yes | identity | Created by your backend. |
| `checkoutClientSecret` | yes | identity | Returned by `create-session` for `embedded` sessions. Never put it in a URL or log it. |
| `customerAccessSecret` | no | identity | Returned when `create-session` got a `customerId`. Enables saved cards in `CardElement`. |
| `env`, `hostOrigin` | no | identity | `env` is `'test'` or `'prod'` (default), so the SDK connects to production when omitted. `hostOrigin` overrides the checkout origin; leave it unset unless Sunbay tells you to set it. A sandbox API key runs the flow in the sandbox whichever you choose. |
| `locale` | no | live | e.g. `'en'`, `'zh'`. |
| `appearance` | no | live | `{ variables, rules, colorScheme }`. |
| `billingAddress`, `shippingAddress` | no | live | Host-collected addresses. `{}` clears. |
| `paymentMethods` | no | creation only | `{ hide?, order? }`. A later change has no effect. |

**Identity fields.** A change to `sessionId`, `checkoutClientSecret`, `customerAccessSecret`,
`env` or `hostOrigin` recreates the checkout: the status returns to `loading`, `checkout` is
`null`, and every Element below remounts.

**Live fields.** Changes to `locale`, `appearance`, `billingAddress` and `shippingAddress` go
through `checkout.updateCheckout` with only the changed keys. Values are compared structurally,
so passing a new object literal with the same content does not trigger an update.

- A prop changed to `undefined` is **not** cleared. It is omitted from the patch, so the previous
  value stays. To clear it, recreate the checkout (change an identity field) or pass an explicit
  value (for addresses, `{}` clears).
- `updateCheckout` failures only log a development warning with the error code. The update is
  retried on a later render (the failed keys are compared structurally, so an equal new object
  is still resent).

**Creation-time fields.** `paymentMethods` is read at creation only. Changing it later logs a
development warning and has no effect.

**Callbacks.**

- `onError` receives creation failures only, once per failed creation. Cancelled creation
  (`CANCELLED`, for example on unmount or a Strict Mode double effect) is silent.
- `onWarning` receives every checkout warning, including those raised while the checkout was
  initializing (delivered once, not repeated on re-subscribe).

## `useCheckout`

```ts
function useCheckout(): UseCheckoutResult;

type CheckoutStatus = 'loading' | 'ready' | 'error';

interface UseCheckoutResult {
    checkout: CheckoutInstance | null; // null until ready
    status: CheckoutStatus;
    error: CheckoutError | null;
}
```

Throws if used outside `CheckoutProvider`. Use `checkout` for any js capability that has no
component, such as `getSession()`, `refresh()`, `getPaymentStatus()` and `getPaymentMethods()`.

```tsx
function StatusGate(props: { children: React.ReactNode }) {
    const { checkout, status, error } = useCheckout();
    if (status === 'error') return <p>{error?.message}</p>;
    if (!checkout) return <p>Loading</p>;
    return <>{props.children}</>;
}
```

## `useCheckoutEvent`

```ts
function useCheckoutEvent<E extends InstanceEventName>(
    name: E,
    handler: (payload: EventPayloadMap[E]) => void,
): void;

type InstanceEventName =
    | 'paymentResult'
    | 'paymentStateChange'
    | 'error'
    | 'warning'
    | 'expressAvailabilityChange';
```

Subscribes to an instance-level event for the lifetime of the component. The latest `handler` is
always called, and changing it does not resubscribe. Subscription starts when the checkout is
ready, except `'warning'`, which the Provider replays so a late subscriber still sees earlier
warnings once. Throws outside `CheckoutProvider`. For wallet flows listen to both `paymentResult`
and `error` and de-duplicate by `operationId` (see the README).

## `useConfirm`

```ts
function useConfirm(): UseConfirmResult;

interface UseConfirmResult {
    confirm: (opts?: ConfirmOptions) => Promise<PaymentOutcome>;
    isConfirming: boolean;
    outcome: PaymentOutcome | null;
    error: CheckoutError | null;
}
```

`confirm` calls `checkout.confirm(opts)` (including `onOperation` and `resultTimeoutMs`) and
tracks the call. It resolves with the outcome and rejects with the js `CheckoutError`; the same
value is also stored in `error`.

- `pending` is an outcome, not an error. `confirm` resolves with `{ status: 'pending', operationId }`,
  `outcome` holds it, and `error` stays `null`.
- A duplicate call while one is running rejects with `CHECKOUT_BUSY` to its caller. It does not
  change the hook state: `isConfirming`, `outcome` and `error` keep describing the first call.
- Calling before the checkout is ready rejects with `INVALID_OPTIONS` ("Checkout is not ready").
- State is not written after the component unmounts.

```tsx
function ConfirmWithCodes() {
    const { confirm, error } = useConfirm();
    async function run() {
        try {
            await confirm({ resultTimeoutMs: 60_000 });
        } catch (e) {
            if ((e as CheckoutError).code === ErrorCode.CHECKOUT_BUSY) return;
            throw e;
        }
    }
    return (
        <button type="button" onClick={run}>
            {error ? error.code : 'Pay'}
        </button>
    );
}
```

## Element components

```ts
// Component<P> = ForwardRefExoticComponent<P & RefAttributes<CheckoutElement>>
const CardElement: Component<CardElementProps>;
const CardNumberElement: Component<CardNumberElementProps>;
const CardExpiryElement: Component<CardExpiryElementProps>;
const CardCvcElement: Component<CardCvcElementProps>;
const AddressElement: Component<AddressElementProps>; // options.mode is required
const ExpressCheckoutElement: Component<ExpressCheckoutElementProps>;
```

Each component is a `forwardRef` component. The `ref` gives the js `CheckoutElement` handle
(`getState`, `getStatus`, `getAvailableWallets`, `on`, `off`, ...). Render them inside
`CheckoutProvider`. The component creates and mounts the Element once the checkout is ready, and
destroys it on unmount. Mutual-exclusion rules from the js SDK still apply.

Props shared by all Elements (exported as `ElementProps<T>`, where `T` is the Element's options
type; `CardElementProps` and the other per-component props types derive from it):

| Prop | Description |
| --- | --- |
| `options` | The js Element options for that type (`CardElementOptions`, `CardFieldElementOptions`, `AddressElementOptions`, `ExpressCheckoutCallbackOptions`, which is `ExpressCheckoutElementOptions` plus `paymentMethods.applePay.onMerchantValidation`). Required for `AddressElement`. |
| `id`, `className`, `style` | Applied to the container `div` that hosts the iframe. |
| `onReady` | Bound to `elementReady` (the iframe loaded). Payload `ElementReadyEvent`. Field-level `ready` is not exposed. |
| `onChange`, `onFocus`, `onBlur` | The js Element events of the same name. |
| `onLoadError` | Mount failures and `loadError` events, called once per distinct error (see below). |
| `onAvailabilityChange` | `ExpressCheckoutElement` only. Receives `AvailableWallets`. |

### Updatable options

Only `expressCheckout` supports live option updates, and only for these keys, which are sent
through `element.update`:

| Element | Updatable keys |
| --- | --- |
| `ExpressCheckoutElement` | `paymentMethods`, `layout`, `buttonHeight` |
| `CardElement`, `CardNumberElement`, `CardExpiryElement`, `CardCvcElement`, `AddressElement` | none |

Any other option change, and removing one of the three express keys, destroys and recreates the
Element. For card fields this clears what the buyer typed, so avoid changing card options after
mount (for example `cardOnFile` is fixed at creation). A failed `element.update` does not call
`onLoadError`. The Element is destroyed and recreated with the current options, so the iframe
never stays out of date. In development it also logs a console warning with the error code only.

### Error mapping to `onLoadError`

| Situation | `onLoadError` |
| --- | --- |
| `mount()` rejects (`INVALID_OPTIONS`, `RUNTIME_LOAD_FAILED`, `ELEMENT_CONFLICT`, ...) | Called with the `CheckoutError`. |
| The Element emits `loadError` | Called with the event error. |
| Both of the above for the same failure | Called once (the `mount()` rejection mirrors the event). |
| A later `loadError` with a different `errorId` | Called again. The same `errorId` is never reported twice. |
| `CANCELLED` or `INSTANCE_DESTROYED` while unmounting or destroying | Not called. |

`ELEMENT_CONFLICT` (a second singleton Element of the same kind) is reported through
`onLoadError` rather than thrown.

```tsx
function WithRef() {
    const ref = useRef<CheckoutElement>(null);
    const [mode] = useState<'billing' | 'shipping'>('billing');
    return (
        <>
            <AddressElement ref={ref} options={{ mode, style: 'simple' }} />
            <button type="button" onClick={() => console.log(ref.current?.getStatus())}>
                Status
            </button>
        </>
    );
}
```

## Re-exports

From `@sunbay/checkout-sdk-js`: the values `ErrorCode` and `WARNING_CODES`, and the types for
checkout, Elements, events, errors, outcomes, appearance and session views (see
`src/index.ts` for the full list). `createCheckout`, the handle classes and transport internals
are intentionally not re-exported. `version` is the package version string.

Own types exported by this package: `CheckoutProviderProps`, `CheckoutProviderOptions`,
`CheckoutStatus`, `UseCheckoutResult`, `InstanceEventName`, `UseConfirmResult`, `ElementProps`
and the per-component props types (`CardElementProps`, `CardNumberElementProps`,
`CardExpiryElementProps`, `CardCvcElementProps`, `AddressElementProps`,
`ExpressCheckoutElementProps`).

## js to react capability table

| js capability | react equivalent |
| --- | --- |
| `createCheckout(opts)` | `CheckoutProvider` `options` (the Provider supplies `signal`) |
| `updateCheckout({ locale, appearance, billingAddress, shippingAddress })` | Provider `options` changes, applied automatically (changed keys only) |
| `create('card' / 'cardNumber' / 'cardExpiry' / 'cardCvc' / 'address' / 'expressCheckout')` with `mount` / `destroy` | The matching Element component |
| `element.update(patch)` | `options` changes on `ExpressCheckoutElement` (`paymentMethods`, `layout`, `buttonHeight`); other changes recreate the Element. `onMerchantValidation` is excluded from patches: its identity may change on every render, and adding or removing it recreates the Element |
| `element.on('change' / 'focus' / 'blur' / 'loadError' / 'elementReady' / 'expressAvailabilityChange')` | Callback props `onChange`, `onFocus`, `onBlur`, `onLoadError`, `onReady`, `onAvailabilityChange` |
| `element.on('ready')` (field-level) | Not exposed in v1; use `ref` and `element.on` |
| `getState` / `getStatus` / `getAvailableWallets` | Element `ref` |
| `checkout.confirm(opts)` (with `onOperation`, `resultTimeoutMs`) | `useConfirm()` or `useCheckout().checkout.confirm` |
| `checkout.on(...)` (with warning replay) | `useCheckoutEvent`, and the Provider `onWarning` |
| `getSession` / `refresh` / `getPaymentStatus` / `getPaymentMethods` | `useCheckout().checkout` |
| `destroy` | Automatic when the Provider unmounts |
| `signal` (cancel creation) | Managed by the Provider |
| `ErrorCode` and all public types | Re-exported from this package |

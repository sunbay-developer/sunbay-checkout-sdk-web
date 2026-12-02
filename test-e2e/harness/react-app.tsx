/**
 * React e2e harness app (bundled to react.mjs by build-react.mjs).
 *
 * Query params:
 *   strict=1                         wrap the tree in React.StrictMode
 *   layout=card|split|address|express|all   which Elements to render (default card)
 *
 * Exposes a minimal `window.__sunbayReactHarness` for the Playwright specs. It never touches
 * card values: card entry happens directly in the hosted iframes.
 */
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import {
    CheckoutProvider,
    CardElement,
    CardNumberElement,
    CardExpiryElement,
    CardCvcElement,
    AddressElement,
    ExpressCheckoutElement,
    useCheckout,
    useCheckoutEvent,
    useConfirm,
} from '@sunbay/checkout-sdk-react';

type Layout = 'card' | 'split' | 'address' | 'express' | 'all';

interface HarnessEvent {
    source: string;
    name: string;
    payload: unknown;
}

interface ReactHarness {
    ready: boolean;
    status: string;
    events: HarnessEvent[];
    error: unknown;
    confirm: () => Promise<{ ok: boolean; outcome?: unknown; error?: unknown }>;
    setAppearance: (appearance: Record<string, unknown>) => void;
    /** Unmount the whole React tree (Provider cleanup destroys the checkout). */
    unmount: () => void;
}

const params = new URLSearchParams(window.location.search);
const strict = params.get('strict') === '1';
const layout = (params.get('layout') ?? 'card') as Layout;

const harness: ReactHarness = {
    ready: false,
    status: 'loading',
    events: [],
    error: null,
    confirm: () => Promise.resolve({ ok: false, error: 'not ready' }),
    setAppearance: () => undefined,
    unmount: () => undefined,
};
(window as unknown as { __sunbayReactHarness: ReactHarness }).__sunbayReactHarness = harness;

function push(source: string, name: string, payload: unknown): void {
    harness.events.push({ source, name, payload });
}

/** Generic "element is ready" recorder: card values never appear in these payloads. */
function elementHandlers(source: string) {
    return {
        onReady: (e: unknown) => push(source, 'elementReady', e),
        onChange: (e: unknown) => push(source, 'change', e),
        onLoadError: (e: unknown) => push(source, 'loadError', e),
        onAvailabilityChange: (e: unknown) => push(source, 'expressAvailabilityChange', e),
    };
}

async function createSession(): Promise<{
    sessionId: string;
    checkoutClientSecret: string;
}> {
    let last = 'unknown';
    for (let i = 0; i < 3; i++) {
        try {
            const res = await fetch('/api/create-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    collectBillingAddress: false,
                    collectShippingAddress: layout === 'address' || layout === 'all',
                }),
            });
            const body = await res.json().catch(() => ({}));
            if (res.ok && body.sessionId && body.checkoutClientSecret) return body;
            last = body.error || `create-session failed (${res.status})`;
            if (res.status === 503) break;
        } catch (err) {
            last = String(err);
        }
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
    throw new Error(last);
}

function Bridge(props: { setAppearance: (a: Record<string, unknown>) => void }) {
    const { status, error } = useCheckout();
    const { confirm } = useConfirm();

    useCheckoutEvent('paymentResult', (e) => push('instance', 'paymentResult', e));
    useCheckoutEvent('error', (e) => push('instance', 'error', e));

    React.useEffect(() => {
        harness.status = status;
        harness.error = error;
        harness.ready = status === 'ready';
        harness.setAppearance = props.setAppearance;
        harness.confirm = async () => {
            try {
                const outcome = await confirm();
                return { ok: true, outcome };
            } catch (err) {
                return { ok: false, error: err };
            }
        };
    }, [status, error, confirm, props.setAppearance]);
    return null;
}

function Elements() {
    const showCard = layout === 'card' || layout === 'all';
    const showSplit = layout === 'split' || layout === 'all';
    const showAddress = layout === 'address' || layout === 'all';
    const showExpress = layout === 'express' || layout === 'all';
    return (
        <div>
            {showCard && <CardElement id="r-card" className="slot" {...elementHandlers('r-card')} />}
            {showSplit && (
                <>
                    <CardNumberElement id="r-num" className="slot" {...elementHandlers('r-num')} />
                    <CardExpiryElement id="r-exp" className="slot" {...elementHandlers('r-exp')} />
                    <CardCvcElement id="r-cvc" className="slot" {...elementHandlers('r-cvc')} />
                </>
            )}
            {showAddress && (
                <>
                    <AddressElement
                        id="r-bill"
                        className="slot"
                        options={{ mode: 'billing' }}
                        {...elementHandlers('r-bill')}
                    />
                    <AddressElement
                        id="r-ship"
                        className="slot"
                        options={{ mode: 'shipping' }}
                        {...elementHandlers('r-ship')}
                    />
                </>
            )}
            {showExpress && (
                <ExpressCheckoutElement id="r-express" className="slot" {...elementHandlers('r-express')} />
            )}
        </div>
    );
}

function App(props: { sessionId: string; checkoutClientSecret: string }) {
    const [appearance, setAppearance] = React.useState<Record<string, unknown> | undefined>(undefined);
    const hostOrigin =
        (window as unknown as { E2E_HOSTED_ORIGIN?: string }).E2E_HOSTED_ORIGIN ??
        'http://localhost:3000';
    const options = React.useMemo(
        () => ({
            sessionId: props.sessionId,
            checkoutClientSecret: props.checkoutClientSecret,
            hostOrigin,
            appearance,
        }),
        [props.sessionId, props.checkoutClientSecret, hostOrigin, appearance]
    );
    return (
        <CheckoutProvider options={options as never} onError={(e) => push('provider', 'error', e)}>
            <Bridge setAppearance={setAppearance} />
            <Elements />
        </CheckoutProvider>
    );
}

async function main(): Promise<void> {
    const status = document.getElementById('status');
    try {
        const session = await createSession();
        const tree = <App {...session} />;
        const root = createRoot(document.getElementById('root') as HTMLElement);
        harness.unmount = () => root.unmount();
        root.render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
        if (status) status.textContent = 'rendered';
    } catch (err) {
        harness.status = 'error';
        harness.error = String(err);
        if (status) status.textContent = 'session error';
    }
    (window as unknown as { __sunbayReactHarnessLoaded: boolean }).__sunbayReactHarnessLoaded = true;
}

void main();

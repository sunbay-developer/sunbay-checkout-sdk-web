/**
 * Type-checked copies of the TypeScript snippets in react/README.md and react/docs/api.md.
 * This file is compiled by `tsc --noEmit` (pnpm run type-check) and is never executed: its name
 * does not match the vitest include patterns. When you change a snippet in the docs, change it here.
 */
import { useRef, useState } from 'react';
import {
    AddressElement,
    CardCvcElement,
    CardElement,
    CardExpiryElement,
    CardNumberElement,
    CheckoutProvider,
    ErrorCode,
    ExpressCheckoutElement,
    useCheckout,
    useCheckoutEvent,
    useConfirm,
} from '../src';
import type { CheckoutElement, CheckoutError, PaymentOutcome } from '../src';

declare function showOutcome(outcome: PaymentOutcome): void;
declare function reportError(error: CheckoutError, method?: string, stage?: string): void;
declare function showProcessing(): void;
declare function showError(error: CheckoutError): void;

// README: 5-minute example (combined card Element)
export function PayButton() {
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
                env: 'test',
            }}
            onError={(e) => console.error(e.code)}
        >
            <CardElement onChange={(e) => console.log(e)} onLoadError={(e) => console.error(e.code)} />
            <PayButton />
        </CheckoutProvider>
    );
}

// README: split fields variant
export function SplitFields() {
    return (
        <>
            <CardNumberElement />
            <CardExpiryElement />
            <CardCvcElement />
        </>
    );
}

// README: express wallets with de-duplication by operationId
export function ExpressWallets() {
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

// api.md: useCheckout
export function StatusGate(props: { children: React.ReactNode }) {
    const { checkout, status, error } = useCheckout();
    if (status === 'error') return <p>{error?.message}</p>;
    if (!checkout) return <p>Loading</p>;
    return <>{props.children}</>;
}

// api.md: Element ref and AddressElement
export function WithRef() {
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

// api.md: confirm with options, error handling by code
export function ConfirmWithCodes() {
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

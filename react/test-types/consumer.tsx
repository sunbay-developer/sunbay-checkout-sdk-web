// Type-only consumer of the BUILT package types (dist/index.d.ts). It is compiled against
// several @types/react majors by scripts/check-types-matrix.mjs; it is never executed.
import * as React from 'react';
import {
    CardElement,
    CheckoutProvider,
    ExpressCheckoutElement,
    useCheckout,
    useCheckoutEvent,
    useConfirm,
} from '../dist/index';
import type { CheckoutElement, CheckoutProviderOptions } from '../dist/index';

const options: CheckoutProviderOptions = {
    sessionId: 'cs_test',
    checkoutClientSecret: 'secret',
};

function Pay(): React.ReactElement {
    const { checkout, status } = useCheckout();
    const { confirm, isConfirming } = useConfirm();
    const ref = React.useRef<CheckoutElement>(null);
    useCheckoutEvent('warning', (w) => void w.code);
    void checkout;
    void status;
    return (
        <div>
            <CardElement ref={ref} options={{}} onReady={() => void 0} />
            <ExpressCheckoutElement onAvailabilityChange={() => void 0} />
            <button disabled={isConfirming} onClick={() => void confirm()} />
        </div>
    );
}

export function App(): React.ReactElement {
    return (
        <CheckoutProvider options={options}>
            <Pay />
        </CheckoutProvider>
    );
}

// The component must be usable as a JSX element type and as a plain function.
export const asElement: React.ReactElement = CheckoutProvider({ options });

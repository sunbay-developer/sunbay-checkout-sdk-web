import { createRef, StrictMode } from 'react';
import type { ReactElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutElement } from '@sunbay/checkout-sdk-js';
import { CheckoutProvider } from '../src/CheckoutProvider';
import {
    AddressElement,
    CardCvcElement,
    CardElement,
    CardExpiryElement,
    CardNumberElement,
    ELEMENT_COMPONENTS,
    ExpressCheckoutElement,
} from '../src/elements';
import { IMMUTABLE_OPTION_KEYS } from '../src/elements/immutableOptions';
import { createFakeCheckout } from './support/fakeCheckout';
import type { FakeCheckout, FakeElement } from './support/fakeCheckout';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
});

let fake: FakeCheckout;

const options = { sessionId: 'sess_1', checkoutClientSecret: 'cs_test_x', env: 'test' as const };

function tree(ui: ReactElement) {
    return <CheckoutProvider options={options}>{ui}</CheckoutProvider>;
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}

/** Render the element inside a provider and resolve the checkout. */
async function renderReady(ui: ReactElement) {
    const view = render(tree(ui));
    act(() => fake.resolve());
    await flush();
    return view;
}

function cancelled(code: 'CANCELLED' | 'INSTANCE_DESTROYED') {
    return { code, category: 'runtime', message: 'x', errorId: 'e' };
}

const TYPES = [
    ['card', CardElement],
    ['cardNumber', CardNumberElement],
    ['cardExpiry', CardExpiryElement],
    ['cardCvc', CardCvcElement],
    ['address', AddressElement],
    ['expressCheckout', ExpressCheckoutElement],
] as const;

function propsFor(type: string) {
    return type === 'address' ? { options: { mode: 'billing' as const } } : {};
}

beforeEach(() => {
    fake = createFakeCheckout();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('Element components', () => {
    it.each(TYPES)(
        'mounts into its own container once the checkout is ready and renders a placeholder before (%s)',
        async (type, Component) => {
            const C = Component as unknown as (p: Record<string, unknown>) => ReactElement;
            const { container } = render(
                tree(<C id="field" {...propsFor(type)} />),
            );
            const div = container.querySelector('#field');
            expect(div).not.toBeNull();
            expect(fake.instance.create).not.toHaveBeenCalled();

            act(() => fake.resolve());
            await flush();

            expect(fake.instance.create).toHaveBeenCalledTimes(1);
            expect(fake.instance.create.mock.calls[0][0]).toBe(type);
            const element = fake.instance.elements[0];
            expect(element.mount).toHaveBeenCalledTimes(1);
            expect(element.mount.mock.calls[0][0]).toBe(div);
        },
    );

    it('registers each component under its element type', () => {
        expect(Object.keys(ELEMENT_COMPONENTS).sort()).toEqual(Object.keys(IMMUTABLE_OPTION_KEYS).sort());
    });

    it('destroys the element on unmount', async () => {
        const { unmount } = await renderReady(<CardElement />);
        const element = fake.instance.elements[0];
        unmount();
        expect(element.destroy).toHaveBeenCalledTimes(1);
    });

    it('passes id, className and style to the container', async () => {
        const { container } = await renderReady(
            <CardElement id="c1" className="box" style={{ width: 120 }} />,
        );
        const div = container.querySelector('#c1') as HTMLElement;
        expect(div.className).toBe('box');
        expect(div.style.width).toBe('120px');
    });

    it('options change of a mutable key calls element.update with the patch', async () => {
        const view = await renderReady(<CardElement options={{ showPostalCode: true }} />);
        const element = fake.instance.elements[0];
        view.rerender(tree(<CardElement options={{ showPostalCode: false }} />));
        expect(element.update).toHaveBeenCalledTimes(1);
        expect(element.update).toHaveBeenCalledWith({ showPostalCode: false });
        // An equal inline literal does not trigger another update.
        view.rerender(tree(<CardElement options={{ showPostalCode: false }} />));
        expect(element.update).toHaveBeenCalledTimes(1);
        expect(fake.instance.create).toHaveBeenCalledTimes(1);
    });

    it('swallows an update failure and warns with the error code only in development', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const view = await renderReady(<CardElement options={{ showPostalCode: true }} />);
        const element = fake.instance.elements[0];
        element.update.mockRejectedValueOnce({ code: 'INVALID_PARAMETER', message: 'secret-ish' });
        view.rerender(tree(<CardElement options={{ showPostalCode: false }} />));
        await flush();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toContain('INVALID_PARAMETER');
        expect(String(warn.mock.calls[0][0])).not.toContain('secret-ish');
    });

    const IMMUTABLE_CASES = (Object.entries(IMMUTABLE_OPTION_KEYS) as [string, readonly string[]][]).flatMap(
        ([type, keys]) => keys.map((key) => [type, key] as const),
    );

    it.each(IMMUTABLE_CASES)(
        'options change of an immutable key destroys and recreates the element (%s.%s)',
        async (type, key) => {
            const Component = ELEMENT_COMPONENTS[type as keyof typeof ELEMENT_COMPONENTS] as unknown as (
                p: Record<string, unknown>,
            ) => ReactElement;
            const base = type === 'address' ? { mode: 'billing' } : {};
            const view = await renderReady(<Component options={{ ...base, [key]: { v: 1 } }} />);
            const first = fake.instance.elements[0];
            // Same serialized value: nothing happens.
            view.rerender(tree(<Component options={{ ...base, [key]: { v: 1 } }} />));
            expect(fake.instance.create).toHaveBeenCalledTimes(1);

            view.rerender(tree(<Component options={{ ...base, [key]: { v: 2 } }} />));
            expect(first.destroy).toHaveBeenCalledTimes(1);
            expect(first.update).not.toHaveBeenCalled();
            expect(fake.instance.create).toHaveBeenCalledTimes(2);
            expect(fake.instance.elements[1].mount).toHaveBeenCalledTimes(1);
        },
    );

    it('recreates the element when the checkout instance changes', async () => {
        const view = await renderReady(<CardElement />);
        const first = fake.instance.elements[0];
        view.rerender(
            <CheckoutProvider options={{ ...options, sessionId: 'sess_2' }}>
                <CardElement />
            </CheckoutProvider>,
        );
        expect(first.destroy).toHaveBeenCalledTimes(1);
        const next = fake.createInstance();
        act(() => fake.resolve(next));
        await flush();
        expect(next.create).toHaveBeenCalledTimes(1);
    });

    it('callback props use the latest closure without resubscribing', async () => {
        const first = vi.fn();
        const second = vi.fn();
        const view = await renderReady(<CardElement onChange={first} />);
        const element = fake.instance.elements[0];
        const subscriptions = element.on.mock.calls.length;
        view.rerender(tree(<CardElement onChange={second} />));
        expect(element.on.mock.calls.length).toBe(subscriptions);
        expect(element.off).not.toHaveBeenCalled();
        act(() => element.emit('change', { elementId: 'x', empty: false, complete: false }));
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('maps element events to callback props', async () => {
        const cb = {
            onReady: vi.fn(),
            onFocus: vi.fn(),
            onBlur: vi.fn(),
            onLoadError: vi.fn(),
        };
        await renderReady(<CardElement {...cb} />);
        const element = fake.instance.elements[0];
        const ready = { elementId: 'x' };
        const error = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e' };
        act(() => {
            element.emit('elementReady', ready);
            element.emit('focus', { elementId: 'x' });
            element.emit('blur', { elementId: 'x' });
            element.emit('loadError', { elementId: 'x', error });
        });
        expect(cb.onReady).toHaveBeenCalledWith(ready);
        expect(cb.onFocus).toHaveBeenCalledTimes(1);
        expect(cb.onBlur).toHaveBeenCalledTimes(1);
        expect(cb.onLoadError).toHaveBeenCalledWith(error);
        // Field-level `ready` is not exposed in v1.
        expect(element.handlers.has('ready')).toBe(false);
    });

    it('ref exposes the CheckoutElement (getState, getStatus, update)', async () => {
        const ref = createRef<CheckoutElement>();
        const calls: unknown[] = [];
        const view = await renderReady(<CardElement ref={ref} />);
        const element = fake.instance.elements[0];
        expect(ref.current).toBe(element);
        expect(typeof ref.current!.getState).toBe('function');
        expect(typeof ref.current!.getStatus).toBe('function');
        expect(typeof ref.current!.update).toBe('function');
        view.unmount();
        expect(ref.current).toBeNull();

        const cbRef = (e: unknown) => calls.push(e);
        fake = createFakeCheckout();
        const second = render(tree(<CardElement ref={cbRef} />));
        act(() => fake.resolve());
        await flush();
        expect(calls[0]).toBe(fake.instance.elements[0]);
        second.unmount();
        expect(calls[calls.length - 1]).toBeNull();
    });

    it('ExpressCheckoutElement fires onAvailabilityChange and getAvailableWallets through ref', async () => {
        const ref = createRef<CheckoutElement>();
        const onAvailabilityChange = vi.fn();
        await renderReady(
            <ExpressCheckoutElement ref={ref} onAvailabilityChange={onAvailabilityChange} />,
        );
        const element = fake.instance.elements[0];
        const wallets = { applePay: true, googlePay: false };
        act(() => element.emit('expressAvailabilityChange', { availableWallets: wallets }));
        expect(onAvailabilityChange).toHaveBeenCalledWith(wallets);
        expect(ref.current!.getAvailableWallets!()).toEqual({ applePay: false, googlePay: false });
        expect(element.getAvailableWallets).toHaveBeenCalledTimes(1);
    });

    it('CardElement + CardNumberElement reports ELEMENT_CONFLICT via onLoadError, logs a dev warning, and siblings stay mounted', async () => {
        const conflict = { code: 'ELEMENT_CONFLICT', category: 'runtime', message: 'c', errorId: 'e' };
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const original = fake.instance.create.getMockImplementation()!;
        fake.instance.create.mockImplementation((type: string, o?: unknown) => {
            if (type === 'cardNumber') {
                throw conflict;
            }
            return original(type, o);
        });
        const onLoadError = vi.fn();
        const sibling = vi.fn();
        await renderReady(
            <>
                <CardElement onLoadError={sibling} />
                <CardNumberElement onLoadError={onLoadError} />
                <ExpressCheckoutElement />
            </>,
        );
        expect(onLoadError).toHaveBeenCalledTimes(1);
        expect(onLoadError).toHaveBeenCalledWith(conflict);
        expect(sibling).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(String(consoleError.mock.calls[0][0])).toContain('ELEMENT_CONFLICT');
        expect(fake.instance.elements.map((e: FakeElement) => e.type)).toEqual(['card', 'expressCheckout']);
        expect(fake.instance.elements.every((e: FakeElement) => e.mount.mock.calls.length === 1)).toBe(true);
    });

    it.each(['CANCELLED', 'INSTANCE_DESTROYED'] as const)(
        'mount rejected with CANCELLED or INSTANCE_DESTROYED is silent (%s, also under Strict Mode)',
        async (code) => {
            const onLoadError = vi.fn();
            const view = render(
                <StrictMode>{tree(<CardElement onLoadError={onLoadError} />)}</StrictMode>,
            );
            act(() => fake.resolve());
            await flush();
            for (const element of fake.instance.elements) {
                element.rejectMount(cancelled(code));
            }
            await flush();
            view.unmount();
            await flush();
            expect(onLoadError).toHaveBeenCalledTimes(0);
        },
    );

    it('loadError event and mount rejection for the same element call onLoadError once', async () => {
        const onLoadError = vi.fn();
        await renderReady(<CardElement onLoadError={onLoadError} />);
        const element = fake.instance.elements[0];
        const error = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e' };
        act(() => element.emit('loadError', { elementId: 'x', error }));
        element.rejectMount(error);
        await flush();
        expect(onLoadError).toHaveBeenCalledTimes(1);
        expect(onLoadError).toHaveBeenCalledWith(error);
    });

    it('reports a mount rejection through onLoadError', async () => {
        const onLoadError = vi.fn();
        await renderReady(<CardElement onLoadError={onLoadError} />);
        const error = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e' };
        fake.instance.elements[0].rejectMount(error);
        await flush();
        expect(onLoadError).toHaveBeenCalledWith(error);
    });

    it('toggling an element off and on remounts cleanly', async () => {
        const view = await renderReady(<CardElement />);
        const first = fake.instance.elements[0];
        view.rerender(tree(<div />));
        expect(first.destroy).toHaveBeenCalledTimes(1);
        view.rerender(tree(<CardElement />));
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
        expect(fake.instance.elements[1].mount).toHaveBeenCalledTimes(1);
        expect(fake.instance.elements[1].destroy).not.toHaveBeenCalled();
    });

    it('change payload is forwarded untouched and the component never reads a card value', async () => {
        const onChange = vi.fn();
        await renderReady(<CardElement onChange={onChange} />);
        const element = fake.instance.elements[0];
        const payload = { elementId: 'x', empty: false, complete: true, brand: 'visa' };
        act(() => element.emit('change', payload));
        expect(onChange.mock.calls[0][0]).toBe(payload);
        expect(element.getState).not.toHaveBeenCalled();
    });

    it('renders only the container while the checkout is loading', () => {
        const { container } = render(tree(<CardElement id="c" />));
        expect(container.querySelector('#c')).not.toBeNull();
        expect(fake.instance.create).not.toHaveBeenCalled();
    });
});

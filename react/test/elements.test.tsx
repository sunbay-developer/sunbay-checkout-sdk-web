import { createRef, StrictMode } from 'react';
import type { ReactElement } from 'react';
import { act, cleanup, render } from './support/rtl';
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
import { UPDATABLE_OPTION_KEYS } from '../src/elements/updatableOptions';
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
        expect(Object.keys(ELEMENT_COMPONENTS).sort()).toEqual(Object.keys(UPDATABLE_OPTION_KEYS).sort());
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

    it('options change of an updatable key calls element.update with the patch', async () => {
        const view = await renderReady(<ExpressCheckoutElement options={{ buttonHeight: 40 }} />);
        const element = fake.instance.elements[0];
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        expect(element.update).toHaveBeenCalledTimes(1);
        expect(element.update).toHaveBeenCalledWith({ buttonHeight: 48 });
        // An equal inline literal does not trigger another update.
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        expect(element.update).toHaveBeenCalledTimes(1);
        view.rerender(
            tree(<ExpressCheckoutElement options={{ buttonHeight: 48, layout: { maxColumns: 2 } }} />),
        );
        expect(element.update).toHaveBeenCalledTimes(2);
        expect(element.update).toHaveBeenLastCalledWith({ layout: { maxColumns: 2 } });
        view.rerender(
            tree(
                <ExpressCheckoutElement
                    options={{ buttonHeight: 48, layout: { maxColumns: 2 }, paymentMethods: { applePay: true } }}
                />,
            ),
        );
        expect(element.update).toHaveBeenLastCalledWith({ paymentMethods: { applePay: true } });
        expect(fake.instance.create).toHaveBeenCalledTimes(1);
        expect(element.destroy).not.toHaveBeenCalled();
    });

    describe('applePay onMerchantValidation', () => {
        const MID = 'merchant.test.example';
        const validation = (tag: string) => async () => ({ session: { tag } });
        const withCallback = (fn: () => Promise<{ session: Record<string, unknown> }>, extra: object = {}) => (
            <ExpressCheckoutElement
                options={{ paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: fn, ...extra } } } as never}
            />
        );

        it('passes a stable wrapper to create that calls the latest callback', async () => {
            const view = await renderReady(withCallback(validation('first')));
            const created = (
                fake.instance.elements[0].options as {
                    paymentMethods: { applePay: { onMerchantValidation: (a: { validationUrl: string }) => Promise<unknown> } };
                }
            ).paymentMethods.applePay.onMerchantValidation;
            view.rerender(tree(withCallback(validation('second'))));
            expect(await created({ validationUrl: 'https://apple/x' })).toEqual({ session: { tag: 'second' } });
        });

        it('a new callback identity alone neither updates nor recreates the element', async () => {
            const view = await renderReady(withCallback(validation('a')));
            const element = fake.instance.elements[0];
            view.rerender(tree(withCallback(validation('b'))));
            expect(element.update).not.toHaveBeenCalled();
            expect(element.destroy).not.toHaveBeenCalled();
            expect(fake.instance.create).toHaveBeenCalledTimes(1);
        });

        it('sends a patch without the callback when another applePay option changes', async () => {
            const view = await renderReady(withCallback(validation('a'), { buttonTheme: 'black' }));
            const element = fake.instance.elements[0];
            view.rerender(tree(withCallback(validation('a'), { buttonTheme: 'white' })));
            expect(element.update).toHaveBeenCalledTimes(1);
            expect(element.update).toHaveBeenCalledWith({ paymentMethods: { applePay: { buttonTheme: 'white' } } });
        });

        it('keeps merchantIdentifier out of update patches and recreates when it changes', async () => {
            const view = await renderReady(withCallback(validation('a'), { buttonTheme: 'black' }));
            const element = fake.instance.elements[0];
            view.rerender(tree(withCallback(validation('a'), { buttonTheme: 'white' })));
            expect(JSON.stringify(element.update.mock.calls)).not.toContain('merchantIdentifier');
            expect(fake.instance.create).toHaveBeenCalledTimes(1);
            view.rerender(
                tree(
                    <ExpressCheckoutElement
                        options={
                            {
                                paymentMethods: {
                                    applePay: {
                                        merchantIdentifier: 'merchant.other.example',
                                        onMerchantValidation: validation('a'),
                                        buttonTheme: 'white',
                                    },
                                },
                            } as never
                        }
                    />,
                ),
            );
            expect(fake.instance.create).toHaveBeenCalledTimes(2);
        });

        it('adding or removing the callback recreates the element', async () => {
            const view = await renderReady(<ExpressCheckoutElement options={{ paymentMethods: { applePay: true } }} />);
            view.rerender(tree(withCallback(validation('a'))));
            expect(fake.instance.create).toHaveBeenCalledTimes(2);
            view.rerender(tree(<ExpressCheckoutElement options={{ paymentMethods: { applePay: true } }} />));
            expect(fake.instance.create).toHaveBeenCalledTimes(3);
        });
    });

    it('removing an updatable key recreates the element instead of keeping the old value', async () => {
        const view = await renderReady(
            <ExpressCheckoutElement options={{ buttonHeight: 48, layout: { maxColumns: 2 } }} />,
        );
        const first = fake.instance.elements[0];
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        expect(first.destroy).toHaveBeenCalledTimes(1);
        expect(first.update).not.toHaveBeenCalled();
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
        expect(fake.instance.elements[1].options).toEqual({ buttonHeight: 48 });
        expect(fake.instance.elements[1].mount).toHaveBeenCalledTimes(1);
    });

    it('recreates the element after a failed update so it reflects the current props, and warns with the code only in development', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const onLoadError = vi.fn();
        const view = await renderReady(
            <ExpressCheckoutElement options={{ buttonHeight: 40 }} onLoadError={onLoadError} />,
        );
        const element = fake.instance.elements[0];
        element.update.mockRejectedValueOnce({ code: 'INVALID_PARAMETER', message: 'secret-ish' });
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} onLoadError={onLoadError} />));
        await flush();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toContain('INVALID_PARAMETER');
        expect(String(warn.mock.calls[0][0])).not.toContain('secret-ish');
        expect(onLoadError).not.toHaveBeenCalled();
        expect(element.destroy).toHaveBeenCalledTimes(1);
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
        expect(fake.instance.elements[1].options).toEqual({ buttonHeight: 48 });
        expect(fake.instance.elements[1].mount).toHaveBeenCalledTimes(1);
        expect(fake.instance.elements[1].update).not.toHaveBeenCalled();
    });

    it('recreates the element when update throws synchronously', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const view = await renderReady(<ExpressCheckoutElement options={{ buttonHeight: 40 }} />);
        fake.instance.elements[0].update.mockImplementationOnce(() => {
            throw { code: 'INVALID_PARAMETER' };
        });
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        await flush();
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
        expect(fake.instance.elements[1].options).toEqual({ buttonHeight: 48 });
    });

    it('an update failure that settles after unmount does not recreate the element', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const view = await renderReady(<ExpressCheckoutElement options={{ buttonHeight: 40 }} />);
        const element = fake.instance.elements[0];
        let rejectUpdate: (e: unknown) => void = () => undefined;
        element.update.mockImplementationOnce(() => new Promise((_r, reject) => (rejectUpdate = reject)));
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        view.unmount();
        rejectUpdate({ code: 'INVALID_PARAMETER' });
        await flush();
        expect(fake.instance.create).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalled();
    });

    it('an update failure that settles after a recreate does not recreate again', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const view = await renderReady(<ExpressCheckoutElement options={{ buttonHeight: 40 }} />);
        const first = fake.instance.elements[0];
        let rejectUpdate: (e: unknown) => void = () => undefined;
        first.update.mockImplementationOnce(() => new Promise((_r, reject) => (rejectUpdate = reject)));
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48 }} />));
        // A non-updatable change recreates the element while the update is still pending.
        view.rerender(tree(<ExpressCheckoutElement options={{ buttonHeight: 48, appearance: {} } as never} />));
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
        rejectUpdate({ code: 'INVALID_PARAMETER' });
        await flush();
        expect(fake.instance.create).toHaveBeenCalledTimes(2);
    });

    const RECREATE_CASES = [
        ['card', 'showPostalCode', true, false],
        ['card', 'cardOnFile', { a: 1 }, { a: 2 }],
        ['cardNumber', 'appearance', { theme: 'a' }, { theme: 'b' }],
        ['cardExpiry', 'appearance', { theme: 'a' }, { theme: 'b' }],
        ['cardCvc', 'appearance', { theme: 'a' }, { theme: 'b' }],
        ['address', 'style', { v: 1 }, { v: 2 }],
        ['expressCheckout', 'appearance', { theme: 'a' }, { theme: 'b' }],
    ] as const;

    it.each(RECREATE_CASES)(
        'non-updatable option change recreates the element and never calls update (%s.%s)',
        async (type, key, before, after) => {
            const Component = ELEMENT_COMPONENTS[type] as unknown as (
                p: Record<string, unknown>,
            ) => ReactElement;
            const base = type === 'address' ? { mode: 'billing' } : {};
            const view = await renderReady(<Component options={{ ...base, [key]: before }} />);
            const first = fake.instance.elements[0];
            // Equal value: nothing happens.
            view.rerender(tree(<Component options={{ ...base, [key]: structuredClone(before) }} />));
            expect(fake.instance.create).toHaveBeenCalledTimes(1);

            view.rerender(tree(<Component options={{ ...base, [key]: after }} />));
            expect(first.destroy).toHaveBeenCalledTimes(1);
            expect(first.update).not.toHaveBeenCalled();
            expect(fake.instance.create).toHaveBeenCalledTimes(2);
            expect(fake.instance.elements[1].mount).toHaveBeenCalledTimes(1);
            expect(fake.instance.elements[1].update).not.toHaveBeenCalled();
        },
    );

    it('the fake rejects update with UNSUPPORTED_CAPABILITY for every non-express type', async () => {
        for (const type of ['card', 'cardNumber', 'cardExpiry', 'cardCvc', 'address'] as const) {
            const element = fake.instance.create(type, {}) as FakeElement;
            await expect(element.update({})).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
        }
        const express = fake.instance.create('expressCheckout', {}) as FakeElement;
        await expect(express.update({})).resolves.toBeUndefined();
    });

    it('swapping the ref nulls the old ref and assigns the element to the new one', async () => {
        const first = createRef<CheckoutElement>();
        const second = createRef<CheckoutElement>();
        const view = await renderReady(<CardElement ref={first} />);
        const element = fake.instance.elements[0];
        expect(first.current).toBe(element);
        view.rerender(tree(<CardElement ref={second} />));
        expect(first.current).toBeNull();
        expect(second.current).toBe(element);
        expect(fake.instance.create).toHaveBeenCalledTimes(1);
        view.unmount();
        expect(second.current).toBeNull();
    });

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

    it('a later loadError with a different errorId is reported; a repeated errorId is not', async () => {
        const onLoadError = vi.fn();
        await renderReady(<CardElement onLoadError={onLoadError} />);
        const element = fake.instance.elements[0];
        const e1 = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e1' };
        const e2 = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e2' };
        act(() => element.emit('loadError', { elementId: 'x', error: e1 }));
        element.rejectMount(e1);
        await flush();
        act(() => element.emit('loadError', { elementId: 'x', error: { ...e1 } }));
        act(() => element.emit('loadError', { elementId: 'x', error: e2 }));
        expect(onLoadError.mock.calls).toEqual([[e1], [e2]]);
    });

    it('a mount rejection that mirrors an already reported loadError is not reported again, even with its own errorId', async () => {
        const onLoadError = vi.fn();
        await renderReady(<CardElement onLoadError={onLoadError} />);
        const element = fake.instance.elements[0];
        const e1 = { code: 'RUNTIME_LOAD_FAILED', category: 'runtime', message: 'm', errorId: 'e1' };
        act(() => element.emit('loadError', { elementId: 'x', error: e1 }));
        // js builds a fallback error (new errorId) when the loadError payload has none.
        element.rejectMount({ ...e1, errorId: 'fallback' });
        await flush();
        expect(onLoadError).toHaveBeenCalledTimes(1);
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

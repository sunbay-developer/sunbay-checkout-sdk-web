import { StrictMode, version as reactVersion, useContext } from 'react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '../src/CheckoutProvider';
import type { CheckoutProviderOptions } from '../src/CheckoutProvider';
import { CheckoutContext } from '../src/context';
import type { CheckoutContextValue } from '../src/context';
import { createFakeCheckout } from './support/fakeCheckout';
import type { FakeCheckout } from './support/fakeCheckout';

vi.mock('@sunbay/checkout-sdk-js', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@sunbay/checkout-sdk-js');
    const { mockModule } = await import('./support/fakeCheckout');
    return mockModule(actual);
});

const SECRET = 'cs_test_SECRET_VALUE';
const CUSTOMER_SECRET = 'cas_test_CUSTOMER_SECRET';

function baseOptions(over: Partial<CheckoutProviderOptions> = {}): CheckoutProviderOptions {
    return {
        sessionId: 'sess_1',
        checkoutClientSecret: SECRET,
        customerAccessSecret: CUSTOMER_SECRET,
        env: 'test',
        ...over,
    };
}

let fake: FakeCheckout;
let latest: CheckoutContextValue | null;

function Probe() {
    latest = useContext(CheckoutContext);
    return null;
}

function Tree(props: {
    options: CheckoutProviderOptions;
    onError?: (e: never) => void;
    onWarning?: (w: never) => void;
    children?: ReactNode;
}) {
    return (
        <CheckoutProvider
            options={props.options}
            onError={props.onError as never}
            onWarning={props.onWarning as never}
        >
            <Probe />
            {props.children}
        </CheckoutProvider>
    );
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
}

beforeEach(() => {
    fake = createFakeCheckout();
    latest = null;
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('CheckoutProvider', () => {
    it('status goes loading then ready and exposes the instance', async () => {
        render(<Tree options={baseOptions()} />);
        expect(latest?.status).toBe('loading');
        expect(latest?.checkout).toBeNull();
        await act(async () => fake.resolve());
        expect(latest?.status).toBe('ready');
        expect(latest?.checkout).toBe(fake.instance);
        expect(latest?.error).toBeNull();
    });

    it.each(['INVALID_OPTIONS', 'RUNTIME_LOAD_FAILED', 'PROTOCOL_UNSUPPORTED'])(
        'createCheckout failure sets status error, fills error and calls onError once (%s)',
        async (code) => {
            const onError = vi.fn();
            render(<Tree options={baseOptions()} onError={onError} />);
            const err = { code, category: 'runtime', message: 'boom', errorId: 'e1' };
            await act(async () => fake.reject(err));
            expect(latest?.status).toBe('error');
            expect(latest?.error).toBe(err);
            expect(latest?.checkout).toBeNull();
            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError).toHaveBeenCalledWith(err);
        },
    );

    it('unmount destroys the instance', async () => {
        const { unmount } = render(<Tree options={baseOptions()} />);
        await act(async () => fake.resolve());
        unmount();
        expect(fake.instance.destroy).toHaveBeenCalledTimes(1);
    });

    it('unmount while creating aborts the signal, never sets state, destroys a late result', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const onError = vi.fn();
        fake.ignoreAbort = true;
        const { unmount } = render(<Tree options={baseOptions()} onError={onError} />);
        const signal = fake.signal()!;
        expect(signal.aborted).toBe(false);
        unmount();
        expect(signal.aborted).toBe(true);
        // A late result that ignores the abort is destroyed, not adopted.
        fake.calls[0].resolve(fake.instance);
        await flush();
        expect(fake.instance.destroy).toHaveBeenCalledTimes(1);
        expect(onError).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it('CANCELLED rejections are swallowed: no error state and no onError', async () => {
        const onError = vi.fn();
        render(<Tree options={baseOptions()} onError={onError} />);
        await act(async () =>
            fake.reject({ code: 'CANCELLED', category: 'runtime', message: 'x', errorId: 'e' }),
        );
        expect(latest?.status).toBe('loading');
        expect(latest?.error).toBeNull();
        expect(onError).not.toHaveBeenCalled();
    });

    it.each([
        ['sessionId', { sessionId: 'sess_2' }],
        ['checkoutClientSecret', { checkoutClientSecret: 'cs_other' }],
        ['customerAccessSecret', { customerAccessSecret: 'cas_other' }],
        ['env', { env: 'dev' as const }],
        ['hostOrigin', { hostOrigin: 'https://host.example.com' }],
    ])('identity change (%s) destroys the old instance and creates a new one', async (_n, patch) => {
        const view = render(<Tree options={baseOptions()} />);
        await act(async () => fake.resolve());
        expect(latest?.status).toBe('ready');
        const second = fake.createInstance();
        view.rerender(<Tree options={baseOptions(patch)} />);
        expect(fake.instance.destroy).toHaveBeenCalledTimes(1);
        expect(latest?.status).toBe('loading');
        expect(latest?.checkout).toBeNull();
        expect(fake.createCheckoutMock).toHaveBeenCalledTimes(2);
        await act(async () => fake.resolve(second));
        expect(latest?.status).toBe('ready');
        expect(latest?.checkout).toBe(second);
    });

    it('inline options literal re-rendered with equal values does not recreate or call updateCheckout', async () => {
        const make = () =>
            baseOptions({
                locale: 'en-US',
                appearance: { variables: { colorPrimary: '#000' } } as never,
                billingAddress: { country: 'US' } as never,
                paymentMethods: { hide: ['a'], order: ['b', 'c'] } as never,
            });
        const view = render(<Tree options={make()} />);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={make()} />);
        view.rerender(<Tree options={make()} />);
        expect(fake.createCheckoutMock).toHaveBeenCalledTimes(1);
        expect(fake.instance.updateCheckout).not.toHaveBeenCalled();
        expect(fake.instance.destroy).not.toHaveBeenCalled();
    });

    it('locale, appearance, billingAddress, shippingAddress changes call updateCheckout with only the changed keys', async () => {
        const view = render(<Tree options={baseOptions({ locale: 'en-US' })} />);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} />);
        expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({ locale: 'zh-CN' });

        const appearance = { variables: { colorPrimary: '#111' } } as never;
        view.rerender(<Tree options={baseOptions({ locale: 'zh-CN', appearance })} />);
        expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({ appearance });

        const billingAddress = { country: 'US' } as never;
        const shippingAddress = { country: 'CA' } as never;
        view.rerender(
            <Tree
                options={baseOptions({ locale: 'zh-CN', appearance, billingAddress, shippingAddress })}
            />,
        );
        expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({
            billingAddress,
            shippingAddress,
        });
        expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(3);
        expect(fake.createCheckoutMock).toHaveBeenCalledTimes(1);
    });

    it('paymentMethods change warns once in development and does not recreate', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const view = render(<Tree options={baseOptions({ paymentMethods: { hide: ['a'] } as never })} />);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={baseOptions({ paymentMethods: { hide: ['b'] } as never })} />);
        view.rerender(<Tree options={baseOptions({ paymentMethods: { hide: ['c'] } as never })} />);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(fake.createCheckoutMock).toHaveBeenCalledTimes(1);
        expect(fake.instance.updateCheckout).not.toHaveBeenCalled();
    });

    it('warnings raised at initialize reach onWarning once, even when a subscriber unsubscribes and resubscribes (Strict Mode)', async () => {
        const onWarning = vi.fn();
        const w = { code: 'W1', message: 'careful' };
        render(
            <StrictMode>
                <Tree options={baseOptions()} onWarning={onWarning} />
            </StrictMode>,
        );
        await act(async () => fake.resolve());
        await act(async () => fake.emit('warning', w));
        expect(onWarning).toHaveBeenCalledTimes(1);
        expect(onWarning).toHaveBeenCalledWith(w);

        // A late subscriber gets the buffered warning once; resubscribing does not repeat it.
        const late = vi.fn();
        const off = latest!.subscribeWarning(late);
        off();
        latest!.subscribeWarning(late);
        expect(late).toHaveBeenCalledTimes(1);
        expect(late).toHaveBeenCalledWith(w);
    });

    it('secrets never appear in the rendered DOM, the error object or console output', async () => {
        const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
            vi.spyOn(console, m).mockImplementation(() => {}),
        );
        const view = render(<Tree options={baseOptions()}>{<span>child</span>}</Tree>);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={baseOptions({ locale: 'fr-FR' })}>{<span>child</span>}</Tree>);
        expect(view.container.innerHTML).not.toContain(SECRET);
        expect(view.container.innerHTML).not.toContain(CUSTOMER_SECRET);
        expect(JSON.stringify(latest?.error)).not.toContain(SECRET);

        const failing = createFakeCheckout();
        const v2 = render(<Tree options={baseOptions()} />);
        await act(async () =>
            failing.reject({ code: 'INVALID_OPTIONS', category: 'client', message: 'bad', errorId: 'e' }),
        );
        expect(JSON.stringify(latest?.error)).not.toContain(SECRET);
        expect(v2.container.innerHTML).not.toContain(SECRET);
        for (const spy of spies) {
            expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
            expect(JSON.stringify(spy.mock.calls)).not.toContain(CUSTOMER_SECRET);
        }
    });

    it.skipIf(Number(reactVersion.split('.')[0]) < 18)(
        'Strict Mode renders create exactly one live instance and leave no listener behind',
        async () => {
            const first = fake.instance;
            const view = render(
                <StrictMode>
                    <Tree options={baseOptions()} />
                </StrictMode>,
            );
            // Strict Mode ran the effect twice: first run aborted, second run live.
            expect(fake.createCheckoutMock).toHaveBeenCalledTimes(2);
            expect(fake.calls[0].options.signal!.aborted).toBe(true);
            expect(fake.calls[1].options.signal!.aborted).toBe(false);
            await act(async () => fake.resolve(first));
            expect(latest?.checkout).toBe(first);
            expect(first.destroy).not.toHaveBeenCalled();
            expect(first.handlers.get('warning')?.size).toBe(1);
            view.unmount();
            expect(first.destroy).toHaveBeenCalledTimes(1);
            expect(first.handlers.get('warning')?.size ?? 0).toBe(0);
        },
    );

    it('server render with renderToString does not access window', () => {
        vi.stubGlobal('window', undefined);
        const html = renderToString(
            <CheckoutProvider options={baseOptions()}>
                <span>ssr</span>
            </CheckoutProvider>,
        );
        expect(html).toContain('ssr');
        expect(html).not.toContain(SECRET);
        expect(fake.createCheckoutMock).not.toHaveBeenCalled();
    });
});

import { StrictMode, useContext } from 'react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { IS_STRICT_DOUBLE_EFFECT, act, render } from './support/rtl';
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


/** Reads the state of every useState hook of the nearest CheckoutProvider fiber above `node`. */
function providerHookStates(node: Element): unknown[] {
    const fiberKey = Object.keys(node).find(
        (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'),
    );
    type Fiber = { type: unknown; return: Fiber | null; memoizedState: Hook | null };
    type Hook = { memoizedState: unknown; queue: unknown; next: Hook | null };
    let fiber: Fiber | null = (node as unknown as Record<string, Fiber>)[fiberKey!] ?? null;
    while (fiber && fiber.type !== CheckoutProvider) {
        fiber = fiber.return;
    }
    const states: unknown[] = [];
    for (let hook = fiber?.memoizedState ?? null; hook; hook = hook.next) {
        if (hook.queue) {
            states.push(hook.memoizedState);
        }
    }
    return states;
}

function safeStringify(value: unknown): string {
    const seen = new WeakSet<object>();
    return JSON.stringify(value, (_k, v: unknown) => {
        if (typeof v === 'object' && v !== null) {
            if (seen.has(v)) return '[cycle]';
            seen.add(v);
        }
        return v;
    });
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

    it('unmount while creating aborts the signal and destroys a late result', async () => {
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
    });

    it('a non-cancel rejection that arrives after unmount does not call onError', async () => {
        const onError = vi.fn();
        fake.ignoreAbort = true;
        const { unmount } = render(<Tree options={baseOptions()} onError={onError} />);
        unmount();
        fake.calls[0].reject({
            code: 'RUNTIME_LOAD_FAILED',
            category: 'runtime',
            message: 'late failure',
            errorId: 'e2',
        });
        await flush();
        expect(onError).not.toHaveBeenCalled();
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

    describe('updateCheckout failures', () => {
        const failure = { code: 'NETWORK_ERROR', category: 'network', message: 'x', errorId: 'e' };

        it('a failed update warns once in development with the code only, skips onError and retries on a later render', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const onError = vi.fn();
            fake.instance.updateCheckout.mockRejectedValueOnce(failure);
            const view = render(<Tree options={baseOptions({ locale: 'en-US' })} onError={onError} />);
            await act(async () => fake.resolve());
            view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} onError={onError} />);
            await flush();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(String(warn.mock.calls[0][0])).toContain('NETWORK_ERROR');
            expect(JSON.stringify(warn.mock.calls)).not.toContain('zh-CN');
            expect(onError).not.toHaveBeenCalled();
            expect(latest?.status).toBe('ready');
            expect(latest?.error).toBeNull();

            // The key was not applied, so the next render sends it again.
            view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} onError={onError} />);
            expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(2);
            expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({ locale: 'zh-CN' });
            await flush();
            view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} onError={onError} />);
            expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(2);
        });

        it('a synchronous throw from updateCheckout does not escape and is reported like a rejection', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            fake.instance.updateCheckout.mockImplementationOnce(() => {
                throw failure;
            });
            const view = render(<Tree options={baseOptions({ locale: 'en-US' })} />);
            await act(async () => fake.resolve());
            expect(() =>
                view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} />),
            ).not.toThrow();
            await flush();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(String(warn.mock.calls[0][0])).toContain('NETWORK_ERROR');
            view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} />);
            expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(2);
        });

        it('restores a failed key even when a later render carries a structurally equal but new object', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            let rejectUpdate: (e: unknown) => void = () => {};
            fake.instance.updateCheckout.mockImplementationOnce(
                () => new Promise((_resolve, reject) => (rejectUpdate = reject)),
            );
            const view = render(<Tree options={baseOptions({ locale: 'en-US' })} />);
            await act(async () => fake.resolve());
            view.rerender(
                <Tree options={baseOptions({ locale: 'en-US', appearance: { variables: { colorPrimary: '#111' } } as never })} />,
            );
            // A later render changes another key and carries a fresh, equal appearance object.
            view.rerender(
                <Tree options={baseOptions({ locale: 'zh-CN', appearance: { variables: { colorPrimary: '#111' } } as never })} />,
            );
            expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(2);
            rejectUpdate(failure);
            await flush();
            view.rerender(
                <Tree options={baseOptions({ locale: 'zh-CN', appearance: { variables: { colorPrimary: '#111' } } as never })} />,
            );
            expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(3);
            expect(fake.instance.updateCheckout.mock.calls[2][0]).toEqual({
                appearance: { variables: { colorPrimary: '#111' } },
            });
        });

        it('a rejection that arrives after unmount stays silent', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            let rejectUpdate: (e: unknown) => void = () => {};
            fake.instance.updateCheckout.mockImplementationOnce(
                () => new Promise((_resolve, reject) => (rejectUpdate = reject)),
            );
            const view = render(<Tree options={baseOptions({ locale: 'en-US' })} />);
            await act(async () => fake.resolve());
            view.rerender(<Tree options={baseOptions({ locale: 'zh-CN' })} />);
            view.unmount();
            rejectUpdate(failure);
            await flush();
            expect(warn).not.toHaveBeenCalled();
        });
    });

    it('a prop that becomes undefined is omitted from the patch and an empty patch skips the call', async () => {
        const appearance = { variables: { colorPrimary: '#111' } } as never;
        const view = render(<Tree options={baseOptions({ locale: 'en-US' })} />);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={baseOptions({ locale: undefined })} />);
        expect(fake.instance.updateCheckout).not.toHaveBeenCalled();

        view.rerender(<Tree options={baseOptions({ locale: 'de-DE' })} />);
        expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({ locale: 'de-DE' });
        view.rerender(<Tree options={baseOptions({ locale: undefined, appearance })} />);
        expect(fake.instance.updateCheckout).toHaveBeenCalledTimes(2);
        expect(fake.instance.updateCheckout).toHaveBeenLastCalledWith({ appearance });
        expect(Object.keys(fake.instance.updateCheckout.mock.calls[1][0])).toEqual(['appearance']);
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
        const w1 = { code: 'W1', message: 'careful' };
        const w2 = { code: 'W2', message: 'again' };
        fake.initialWarnings.push(w1, w2);
        render(
            <StrictMode>
                <Tree options={baseOptions()} onWarning={onWarning} />
            </StrictMode>,
        );
        await act(async () => fake.resolve());
        expect(onWarning.mock.calls).toEqual([[w1], [w2]]);

        // A warning emitted later is delivered once as well.
        const w3 = { code: 'W3', message: 'live' };
        await act(async () => fake.emit('warning', w3));
        expect(onWarning.mock.calls).toEqual([[w1], [w2], [w3]]);

        // A late subscriber gets the buffered warnings once; resubscribing does not repeat them.
        const late = vi.fn();
        const off = latest!.subscribeWarning(late);
        off();
        latest!.subscribeWarning(late);
        expect(late.mock.calls).toEqual([[w1], [w2], [w3]]);
    });

    it('the Provider hook state holds a numeric identity token, never a secret', async () => {
        const view = render(
            <Tree options={baseOptions()}>
                <span id="anchor">child</span>
            </Tree>,
        );
        await act(async () => fake.resolve());
        view.rerender(
            <Tree options={baseOptions({ checkoutClientSecret: `${SECRET}_2` })}>
                <span id="anchor">child</span>
            </Tree>,
        );
        const states = providerHookStates(view.container.querySelector('#anchor')!);
        expect(states.length).toBeGreaterThan(0);
        const serialized = safeStringify(states);
        expect(serialized).not.toContain(SECRET);
        expect(serialized).not.toContain(CUSTOMER_SECRET);
        const providerState = states.find(
            (st): st is { key: unknown } => typeof st === 'object' && st !== null && 'key' in st,
        );
        expect(typeof providerState?.key).toBe('number');
    });

    it('secrets never appear in the rendered DOM, the context value, the error object or console output', async () => {
        const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
            vi.spyOn(console, m).mockImplementation(() => {}),
        );
        const view = render(<Tree options={baseOptions()}>{<span>child</span>}</Tree>);
        await act(async () => fake.resolve());
        view.rerender(<Tree options={baseOptions({ locale: 'fr-FR' })}>{<span>child</span>}</Tree>);
        expect(view.container.innerHTML).not.toContain(SECRET);
        expect(view.container.innerHTML).not.toContain(CUSTOMER_SECRET);
        expect(JSON.stringify(latest)).not.toContain(SECRET);
        expect(JSON.stringify(latest)).not.toContain(CUSTOMER_SECRET);
        view.unmount();

        // A creation failure shaped like the js SDK's error (no secret) goes through the Provider.
        const v2 = render(<Tree options={baseOptions()}>{<span>child</span>}</Tree>);
        await act(async () =>
            fake.reject({
                code: 'INVALID_OPTIONS',
                category: 'client',
                message: 'checkoutClientSecret is invalid',
                errorId: 'e',
            }),
        );
        expect(latest?.status).toBe('error');
        expect(latest?.error).not.toBeNull();
        expect(JSON.stringify(latest?.error)).not.toContain(SECRET);
        expect(JSON.stringify(latest?.error)).not.toContain(CUSTOMER_SECRET);
        expect(JSON.stringify(latest)).not.toContain(SECRET);
        expect(JSON.stringify(latest)).not.toContain(CUSTOMER_SECRET);
        expect(v2.container.innerHTML).not.toContain(SECRET);
        expect(v2.container.innerHTML).not.toContain(CUSTOMER_SECRET);
        for (const spy of spies) {
            expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
            expect(JSON.stringify(spy.mock.calls)).not.toContain(CUSTOMER_SECRET);
        }
    });

    it.skipIf(!IS_STRICT_DOUBLE_EFFECT)(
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

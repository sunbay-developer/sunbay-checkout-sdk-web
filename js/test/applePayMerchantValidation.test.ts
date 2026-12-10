import { describe, expect, it } from 'vitest';
import { CheckoutInstance, type InstanceTransport } from '../src/CheckoutInstance';
import {
    runMerchantValidation,
    splitApplePayCallback,
    type ExpressCheckoutCallbackOptions,
} from '../src/applePayMerchantValidation';
import {
    APPLE_PAY_MERCHANT_VALIDATION_CAPABILITY,
    ErrorCode,
    type CommandName,
    type EventName,
    type InternalEventName,
    type PublicSessionView,
} from '@sunbay/checkout-sdk-protocol';

/** Apple Pay merchant validation (CHECKOUT-T0677): js side of the design in docs/specs. */

const SESSION = {
    sessionId: 'sess_1',
    sessionType: 'payment',
    currency: 'USD',
    totalAmount: 1,
    productList: [],
    taxAmount: 0,
    productAmount: 1,
    description: '',
    expiresAt: '2099-01-01T00:00:00Z',
    collectBillingAddress: false,
    collectShippingAddress: false,
    paymentMethods: [],
    merchantName: 'Acme',
    merchantLogoUrl: '',
} as unknown as PublicSessionView;

interface Mock extends InstanceTransport {
    requests: { name: CommandName; payload: unknown }[];
    emit: (event: string, payload: unknown) => void;
}

function makeTransport(): Mock {
    const handlers = new Map<string, Set<(p: unknown) => void>>();
    return {
        requests: [],
        request(name, payload) {
            this.requests.push({ name, payload });
            return Promise.resolve({});
        },
        on(event: EventName | InternalEventName, handler) {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(handler);
        },
        off(event: EventName | InternalEventName, handler) {
            handlers.get(event)?.delete(handler);
        },
        onHello() {},
        setRuntimeId() {},
        createHiddenIframe() {},
        destroy() {},
        emit(event, payload) {
            for (const h of [...(handlers.get(event) ?? [])]) h(payload);
        },
    };
}

function makeInstance(capabilities: string[]): { instance: CheckoutInstance; transport: Mock } {
    const transport = makeTransport();
    const instance = new CheckoutInstance({
        checkoutId: 'co_1',
        runtimeId: 'rt_1',
        hostOrigin: 'https://checkout.sunbay-dev.com',
        transport,
        capabilities,
        session: SESSION,
    });
    return { instance, transport };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const CAP = APPLE_PAY_MERCHANT_VALIDATION_CAPABILITY;
const MID = 'merchant.test.example';

describe('splitApplePayCallback', () => {
    it('strips the function and sets the flag without mutating the input', () => {
        const handler = async () => ({ session: {} });
        const input: ExpressCheckoutCallbackOptions = {
            buttonHeight: 44,
            paymentMethods: { applePay: { buttonType: 'buy', merchantIdentifier: MID, onMerchantValidation: handler }, googlePay: true },
        };
        const { wire, handler: got } = splitApplePayCallback(input);
        expect(got).toBe(handler);
        expect(wire.paymentMethods?.applePay).toEqual({
            buttonType: 'buy',
            merchantIdentifier: MID,
            merchantValidation: 'merchant',
        });
        expect(wire.paymentMethods?.googlePay).toBe(true);
        expect(wire.buttonHeight).toBe(44);
        expect(JSON.stringify(wire)).not.toContain('onMerchantValidation');
        expect((input.paymentMethods!.applePay as { onMerchantValidation?: unknown }).onMerchantValidation).toBe(handler);
    });

    it('returns the input shape and no handler for applePay true or an object without a callback', () => {
        expect(splitApplePayCallback({ paymentMethods: { applePay: true } })).toEqual({
            wire: { paymentMethods: { applePay: true } },
            handler: undefined,
        });
        expect(splitApplePayCallback({ paymentMethods: { applePay: { buttonTheme: 'black' } } }).handler).toBeUndefined();
    });
});

describe('runMerchantValidation', () => {
    it('returns the session for a plain object', async () => {
        const out = await runMerchantValidation(async ({ validationUrl }) => ({ session: { u: validationUrl } }), 'https://a/b');
        expect(out).toEqual({ session: { u: 'https://a/b' } });
    });

    it.each([
        ['null', async () => null],
        ['an array result', async () => ({ session: [] })],
        ['a string session', async () => ({ session: 'x' })],
        ['a missing session', async () => ({})],
        ['a rejected promise', async () => Promise.reject(new Error('boom'))],
        ['a result whose session getter throws', async () => ({
            get session(): never {
                throw new Error('getter');
            },
        })],
        ['a synchronous throw', () => {
            throw new Error('sync');
        }],
        ['a session over 65536 bytes', async () => ({ session: { big: 'x'.repeat(70000) } })],
    ])('returns an error for %s', async (_name, fn) => {
        const out = await runMerchantValidation(fn as never, 'https://a/b');
        expect(out).toHaveProperty('error.message');
        expect(typeof (out as { error: { message: string } }).error.message).toBe('string');
    });
});

describe('CheckoutInstance with onMerchantValidation', () => {
    it('throws UNSUPPORTED_CAPABILITY when the runtime lacks the capability', () => {
        const { instance } = makeInstance(['card']);
        expect(() =>
            instance.create('expressCheckout', {
                paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) } },
            })
        ).toThrowError(expect.objectContaining({ code: ErrorCode.UNSUPPORTED_CAPABILITY }));
    });

    it('creates the element without the function in its options when supported', () => {
        const { instance } = makeInstance([CAP]);
        const el = instance.create('expressCheckout', {
            paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) } },
        });
        expect(JSON.stringify((el as unknown as { options: unknown }).options)).toContain('"merchantValidation":"merchant"');
    });

    it('runs the handler on the event and sends the command with the same validationId', async () => {
        const { instance, transport } = makeInstance([CAP]);
        const seen: string[] = [];
        instance.create('expressCheckout', {
            paymentMethods: {
                applePay: {
                    merchantIdentifier: MID,
                    onMerchantValidation: async ({ validationUrl }) => {
                        seen.push(validationUrl);
                        return { session: { ok: 1 } };
                    },
                },
            },
        });
        transport.emit('applePayMerchantValidate', { validationId: 'v1', validationUrl: 'https://apple/x' });
        await flush();
        expect(seen).toEqual(['https://apple/x']);
        expect(transport.requests).toContainEqual({
            name: 'applePayMerchantValidated',
            payload: { validationId: 'v1', session: { ok: 1 } },
        });
    });

    it('sends an error answer when the handler rejects', async () => {
        const { instance, transport } = makeInstance([CAP]);
        instance.create('expressCheckout', {
            paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: async () => Promise.reject(new Error('nope')) } },
        });
        transport.emit('applePayMerchantValidate', { validationId: 'v2', validationUrl: 'https://apple/x' });
        await flush();
        const sent = transport.requests.find((r) => r.name === 'applePayMerchantValidated')!;
        expect(sent.payload).toEqual({ validationId: 'v2', error: { message: expect.any(String) } });
    });

    it('answers with an error when no handler is registered', async () => {
        const { transport } = makeInstance([CAP]);
        transport.emit('applePayMerchantValidate', { validationId: 'v3', validationUrl: 'https://apple/x' });
        await flush();
        expect(transport.requests.find((r) => r.name === 'applePayMerchantValidated')!.payload).toEqual({
            validationId: 'v3',
            error: { message: expect.any(String) },
        });
    });

    it('drops a late result after the element is destroyed', async () => {
        const { instance, transport } = makeInstance([CAP]);
        let release!: (v: { session: Record<string, unknown> }) => void;
        const el = instance.create('expressCheckout', {
            paymentMethods: {
                applePay: {
                    merchantIdentifier: MID,
                    onMerchantValidation: () => new Promise((r) => (release = r as typeof release)),
                },
            },
        });
        transport.emit('applePayMerchantValidate', { validationId: 'v4', validationUrl: 'https://apple/x' });
        await el.destroy();
        release({ session: { late: true } });
        await flush();
        expect(transport.requests.some((r) => r.name === 'applePayMerchantValidated')).toBe(false);
    });

    it('rejects update patches that carry the callback or the flag, and sends other patches', async () => {
        const { instance, transport } = makeInstance([CAP]);
        const el = instance.create('expressCheckout', {
            paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) } },
        });
        await expect(
            el.update({ paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) } } } as never)
        ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPTIONS });
        await expect(
            el.update({ paymentMethods: { applePay: { merchantValidation: 'merchant' } } })
        ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPTIONS });
        expect(transport.requests.some((r) => r.name === 'updateElement')).toBe(false);
        await el.update({ paymentMethods: { applePay: { buttonTheme: 'white' } } });
        expect(transport.requests.some((r) => r.name === 'updateElement')).toBe(true);
    });

    it('create requires merchantIdentifier together with the callback, and the callback together with merchantIdentifier', () => {
        const { instance } = makeInstance([CAP]);
        const fn = async () => ({ session: {} });
        const bad = [
            { paymentMethods: { applePay: { onMerchantValidation: fn } } },
            { paymentMethods: { applePay: { merchantIdentifier: MID } } },
            { paymentMethods: { applePay: { merchantIdentifier: '', onMerchantValidation: fn } } },
            { paymentMethods: { applePay: { merchantIdentifier: 'not-a-merchant-id', onMerchantValidation: fn } } },
        ];
        for (const options of bad) {
            expect(() => instance.create('expressCheckout', options as never)).toThrowError(
                expect.objectContaining({ code: ErrorCode.INVALID_OPTIONS })
            );
        }
        expect(() =>
            instance.create('expressCheckout', {
                paymentMethods: { applePay: { merchantIdentifier: MID, onMerchantValidation: fn } },
            })
        ).not.toThrow();
    });

    it('sends merchantIdentifier on the wire next to the flag', () => {
        const { instance } = makeInstance([CAP]);
        const el = instance.create('expressCheckout', {
            paymentMethods: {
                applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) },
            },
        });
        expect((el as unknown as { options: unknown }).options).toEqual({
            paymentMethods: { applePay: { merchantIdentifier: MID, merchantValidation: 'merchant' } },
        });
    });

    it('rejects update patches that carry merchantIdentifier', async () => {
        const { instance, transport } = makeInstance([CAP]);
        const el = instance.create('expressCheckout', {
            paymentMethods: {
                applePay: { merchantIdentifier: MID, onMerchantValidation: async () => ({ session: {} }) },
            },
        });
        await expect(
            el.update({ paymentMethods: { applePay: { merchantIdentifier: 'merchant.other.example' } } } as never)
        ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPTIONS });
        expect(transport.requests.some((r) => r.name === 'updateElement')).toBe(false);
    });
});

/**
 * createCheckout — the merchant SDK's single async entry (spec 4).
 *
 * Flow:
 * 1. Generate `checkoutId`, derive the hosted origin via `resolveHostOrigin(env, hostOrigin)`.
 * 2. Build the transport, `createHiddenIframe()` to load the hosted main iframe.
 * 3. Register onHello; wait for RuntimeHello (timeout 15s → reject RUNTIME_LOAD_FAILED).
 * 4. Pick a common major version (no intersection → reject PROTOCOL_UNSUPPORTED).
 * 5. Send `initialize` (sessionId/locale/appearance/paymentMethods) to obtain
 *    capabilities + PublicSessionView; any step failing rejects and destroys the transport.
 * 6. Inject the handshake runtimeId into the transport, construct and resolve {@link CheckoutInstance}.
 *
 * Security constraint (AGENTS/spec): this layer only orchestrates handshake/initialization and
 * **never touches card values**.
 */

import { MainFrameTransport } from './transport/MainFrameTransport';
import { CheckoutInstance, type InstanceTransport } from './CheckoutInstance';
import { isValidRuntimeHello } from './transport/hello';
import { resolveHostOrigin, type Env } from './config/env';
import {
    ErrorCode,
    PROTOCOL_MAJOR,
    type Appearance,
    type AddressInfo,
    type CheckoutError,
    type InitializeReq,
    type InitializeResp,
    type PaymentMethodFilter,
    type RuntimeHello,
} from '@sunbay/checkout-sdk-protocol';

/** Handshake timeout (ms): matches the transport handshake timeout (15s). */
const HANDSHAKE_TIMEOUT_MS = 15_000;

/** Message of the CANCELLED error (must never contain secrets). */
const CANCEL_MESSAGE = 'createCheckout was cancelled';

/**
 * Internal transport factory injectable when creating a CheckoutInstance (test/advanced use only).
 *
 * Real scenarios use the built-in MainFrameTransport; tests may inject a mock to drive hello/events.
 */
export type TransportFactory = (args: {
    checkoutId: string;
    hostOrigin: string;
}) => InstanceTransport;

/** createCheckout parameters. */
export interface CreateCheckoutOptions {
    /** Checkout session id created by the backend (required). */
    sessionId: string;
    /**
     * Client secret of the session (required). Returned by the merchant backend's `create-session`
     * call when `sessionType` is `embedded`. Hand it to the browser over an authenticated HTTPS
     * response; never put it in a URL or write it to logs.
     */
    checkoutClientSecret: string;
    /**
     * Customer grant credential for card on file (saved cards), optional. Returned by the merchant
     * backend for an authenticated end user (for example with `customerId` in `create-session`).
     * Set once at creation; to change it, create a new checkout. `null`, empty or blank means not
     * provided (no card on file), so the `create-session` value can be passed through as is. Any
     * other non-string rejects with `INVALID_OPTIONS`. Hand it to the browser over an
     * authenticated HTTPS response; never put it in a URL or write it to logs.
     */
    customerAccessSecret?: string | null;
    /** Runtime environment (dev/test/prod), defaults to prod. */
    env?: Env;
    /** Override the hosted origin (takes precedence over env). */
    hostOrigin?: string;
    /**
     * Initial locale, e.g. `'en-US'` or `'zh-CN'`. Sent to the runtime and appended to every
     * Element iframe src, so the first frame renders in that language. Unknown values fall back to
     * the browser language. Change it later with `updateCheckout({ locale })`.
     */
    locale?: string;
    /** Appearance customization. */
    appearance?: Appearance;
    /** Payment method filter (subtractive/reordering only). */
    paymentMethods?: PaymentMethodFilter;
    /**
     * Host-collected billing address. When complete, Apple Pay / Google Pay do not ask the user for
     * it again, and it is used as the default for card `confirm()`.
     */
    billingAddress?: AddressInfo;
    /** Host-collected shipping address (complete = address + name + phone). Same rules as above. */
    shippingAddress?: AddressInfo;
    /**
     * Optional cancellation signal. Aborting before the returned promise resolves destroys the
     * hidden runtime iframe and rejects with a `CANCELLED` error (an already aborted signal
     * rejects without creating any iframe). Aborting after the instance has resolved has no
     * effect: call `destroy()` on the instance instead.
     */
    signal?: AbortSignal;
    /** Internal injection point: custom transport factory (test use; not part of the public API contract). */
    __transportFactory?: TransportFactory;
}

/** Generate a unique id. */
function genId(prefix: string): string {
    const rand = Math.random().toString(36).slice(2);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/** Construct a structured CheckoutError (runtime category). */
function makeError(code: string, message: string): CheckoutError {
    return {
        code,
        message,
        category: 'runtime',
        errorId: genId('err'),
    };
}

/** Default transport factory: the built-in MainFrameTransport. */
const defaultTransportFactory: TransportFactory = ({ checkoutId, hostOrigin }) =>
    new MainFrameTransport({ checkoutId, hostOrigin });

/**
 * Create a checkout instance: resolves after a successful handshake + initialization.
 *
 * @param opts - Checkout parameters.
 * @returns A ready CheckoutInstance.
 * @throws reject CANCELLED (`signal` aborted before the instance resolved) / INVALID_OPTIONS
 *         (missing/blank/non-string checkoutClientSecret, before any iframe is created) /
 *         RUNTIME_LOAD_FAILED (handshake timeout) / PROTOCOL_UNSUPPORTED (no common major
 *         version) / or the initialize business error.
 * @example
 * const checkout = await createCheckout({
 *     sessionId: 'sess_x',
 *     checkoutClientSecret: 'ccs_x', // from your backend's create-session (sessionType: embedded)
 *     env: 'prod',
 * });
 */
export async function createCheckout(opts: CreateCheckoutOptions): Promise<CheckoutInstance> {
    // Validate first so a rejected call creates no iframe. Never echo the supplied value.
    if (typeof opts.checkoutClientSecret !== 'string' || opts.checkoutClientSecret.trim() === '') {
        throw makeError(ErrorCode.INVALID_OPTIONS, 'checkoutClientSecret is required');
    }
    const customerSecret = opts.customerAccessSecret;
    if (customerSecret !== undefined && customerSecret !== null && typeof customerSecret !== 'string') {
        throw makeError(ErrorCode.INVALID_OPTIONS, 'customerAccessSecret must be a string');
    }
    const signal = opts.signal;
    if (signal?.aborted) {
        throw makeError(ErrorCode.CANCELLED, CANCEL_MESSAGE);
    }
    const checkoutId = genId('co');
    const hostOrigin = resolveHostOrigin(opts.env, opts.hostOrigin);
    const factory = opts.__transportFactory ?? defaultTransportFactory;
    const transport = factory({ checkoutId, hostOrigin });

    // Destroy the transport at most once, whichever path (cancel or failure) gets there first.
    let destroyed = false;
    const destroyOnce = (): void => {
        if (!destroyed) {
            destroyed = true;
            transport.destroy();
        }
    };

    // Abort handling: destroy at once and reject the in-flight step via `guard`.
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
        if (!signal) {
            return;
        }
        onAbort = () => {
            destroyOnce();
            reject(makeError(ErrorCode.CANCELLED, CANCEL_MESSAGE));
        };
        signal.addEventListener('abort', onAbort, { once: true });
    });
    cancelled.catch(() => {});
    const guard = <T>(p: Promise<T>): Promise<T> => (signal ? Promise.race([p, cancelled]) : p);

    try {
        // Start the hosted main iframe (hidden, 0 size).
        transport.createHiddenIframe();

        let hello: RuntimeHello;
        try {
            hello = await guard(waitForHello(transport));
        } catch (err) {
            destroyOnce();
            throw err;
        }

        // Pick a common major version.
        if (!hello.supportedMajorVersions.includes(PROTOCOL_MAJOR)) {
            destroyOnce();
            throw makeError(
                ErrorCode.PROTOCOL_UNSUPPORTED,
                `No common major protocol version: SDK=${PROTOCOL_MAJOR}, runtime=${JSON.stringify(hello.supportedMajorVersions)}`
            );
        }

        // Inject the negotiated runtimeId: must happen before sending initialize, otherwise the
        // outbound envelope's runtimeId is an empty string, gets silently dropped by the main
        // endpoint, and causes initialize to time out.
        transport.setRuntimeId(hello.runtimeId);

        // Send initialize.
        const initReq: InitializeReq = {
            sessionId: opts.sessionId,
            checkoutClientSecret: opts.checkoutClientSecret,
            // Not provided (undefined / null / blank) is omitted from the wire entirely.
            ...(typeof customerSecret === 'string' && customerSecret.trim() !== ''
                ? { customerAccessSecret: customerSecret }
                : {}),
            locale: opts.locale,
            appearance: opts.appearance,
            paymentMethods: opts.paymentMethods,
            billingAddress: opts.billingAddress,
            shippingAddress: opts.shippingAddress,
        };
        let initResp: InitializeResp;
        try {
            initResp = (await guard(transport.request('initialize', initReq))) as InitializeResp;
        } catch (err) {
            destroyOnce();
            throw err as CheckoutError;
        }

        // The abort may have fired in the same tick the response won the race: do not hand out an
        // instance that is already torn down.
        if (signal?.aborted) {
            destroyOnce();
            throw makeError(ErrorCode.CANCELLED, CANCEL_MESSAGE);
        }

        return new CheckoutInstance({
            checkoutId,
            runtimeId: hello.runtimeId,
            hostOrigin,
            transport,
            capabilities: initResp.capabilities,
            session: initResp.session,
            initialWarnings: initResp.warnings,
            appearance: opts.appearance,
            locale: opts.locale,
        });
    } finally {
        if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
        }
    }
}

/** Wait for RuntimeHello; reject RUNTIME_LOAD_FAILED on timeout. */
function waitForHello(transport: InstanceTransport): Promise<RuntimeHello> {
    return new Promise<RuntimeHello>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) {
                return;
            }
            settled = true;
            reject(makeError(ErrorCode.RUNTIME_LOAD_FAILED, 'Timed out waiting for hosted runtime handshake'));
        }, HANDSHAKE_TIMEOUT_MS);

        transport.onHello((raw: unknown) => {
            if (settled || !isValidRuntimeHello(raw)) {
                // Malformed hello: ignore and keep waiting (the handshake timeout still applies).
                return;
            }
            settled = true;
            clearTimeout(timer);
            resolve(raw);
        });
    });
}

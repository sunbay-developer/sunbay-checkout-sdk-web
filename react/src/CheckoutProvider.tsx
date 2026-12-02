/** @jsxRuntime classic */
/** @jsx React.createElement */
/** @jsxFrag React.Fragment */
import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createCheckout, ErrorCode } from '@sunbay/checkout-sdk-js';
import type {
    CheckoutError,
    CheckoutInstance,
    CreateCheckoutOptions,
    WarningEvent,
} from '@sunbay/checkout-sdk-js';
import { CheckoutContext } from './context';
import type { CheckoutContextValue, CheckoutStatus } from './context';
import { isDevelopment } from './internal/env';
import { IDENTITY_KEYS, UPDATABLE_KEYS } from './internal/parity';
import type { UpdatableKey } from './internal/parity';
import { structuralEqual } from './internal/structuralEqual';

/** Options accepted by the Provider: everything `createCheckout` takes except internals. */
export type CheckoutProviderOptions = Omit<CreateCheckoutOptions, 'signal' | '__transportFactory'>;

export interface CheckoutProviderProps {
    options: CheckoutProviderOptions;
    /** Called once when creating the checkout fails (never for cancellation). */
    onError?: (error: CheckoutError) => void;
    /** Called for every checkout warning (including those raised during initialize). */
    onWarning?: (warning: WarningEvent) => void;
    children?: ReactNode;
}

type WarningHandler = (w: WarningEvent) => void;

interface WarningRecord {
    buffer: WarningEvent[];
    delivered: WeakMap<WarningHandler, number>;
}

interface ProviderState {
    /** Identity generation (a number, so React state and DevTools never hold a secret). */
    key: number;
    checkout: CheckoutInstance | null;
    status: CheckoutStatus;
    error: CheckoutError | null;
}

type UpdateKey = UpdatableKey;

function identityValues(o: CheckoutProviderOptions): unknown[] {
    return IDENTITY_KEYS.map((k) => o[k] ?? null);
}

function pickUpdatable(o: CheckoutProviderOptions): Partial<Pick<CheckoutProviderOptions, UpdateKey>> {
    const picked: Record<string, unknown> = {};
    UPDATABLE_KEYS.forEach((k) => {
        picked[k] = o[k];
    });
    return picked as Partial<Pick<CheckoutProviderOptions, UpdateKey>>;
}

/**
 * Creates a checkout instance for the given options and shares it with the tree below.
 */
export function CheckoutProvider(props: CheckoutProviderProps): ReactElement {
    const { options, children } = props;
    // The identity values (which include secrets) stay in a ref and are only compared; state and
    // effect dependencies carry a generation number that changes when the identity changes.
    const identityRef = useRef<{ values: unknown[]; generation: number } | null>(null);
    const values = identityValues(options);
    if (identityRef.current === null) {
        identityRef.current = { values, generation: 0 };
    } else if (!structuralEqual(identityRef.current.values, values)) {
        identityRef.current = { values, generation: identityRef.current.generation + 1 };
    }
    const key = identityRef.current.generation;

    const [state, setState] = useState<ProviderState>({
        key,
        checkout: null,
        status: 'loading',
        error: null,
    });

    const optionsRef = useRef(options);
    optionsRef.current = options;
    const onErrorRef = useRef(props.onError);
    onErrorRef.current = props.onError;
    const onWarningRef = useRef(props.onWarning);
    onWarningRef.current = props.onWarning;

    const appliedRef = useRef<Partial<Pick<CheckoutProviderOptions, UpdateKey>>>(
        pickUpdatable(options),
    );
    const destroyedRef = useRef<WeakSet<CheckoutInstance>>(new WeakSet());
    const subscribersRef = useRef<Set<WarningHandler>>(new Set());
    const recordRef = useRef<WarningRecord>({ buffer: [], delivered: new WeakMap() });

    const deliver = useCallback((handler: WarningHandler) => {
        const record = recordRef.current;
        let index = record.delivered.get(handler) ?? 0;
        while (index < record.buffer.length) {
            const w = record.buffer[index];
            index += 1;
            record.delivered.set(handler, index);
            handler(w);
        }
    }, []);

    const subscribeWarning = useCallback(
        (handler: WarningHandler) => {
            subscribersRef.current.add(handler);
            deliver(handler);
            return () => {
                subscribersRef.current.delete(handler);
            };
        },
        [deliver],
    );

    // The `onWarning` prop is an ordinary subscriber (latest closure through a ref).
    useEffect(() => {
        const forward: WarningHandler = (w) => onWarningRef.current?.(w);
        return subscribeWarning(forward);
    }, [subscribeWarning]);

    // Identity effect: one AbortController per run.
    useEffect(() => {
        const controller = new AbortController();
        let cancelled = false;
        let instance: CheckoutInstance | null = null;
        const record: WarningRecord = { buffer: [], delivered: new WeakMap() };
        recordRef.current = record;
        appliedRef.current = pickUpdatable(optionsRef.current);

        const onInstanceWarning: WarningHandler = (w) => {
            record.buffer.push(w);
            subscribersRef.current.forEach((h) => deliver(h));
        };

        setState((prev) =>
            prev.key === key && prev.status === 'loading' && prev.checkout === null
                ? prev
                : { key, checkout: null, status: 'loading', error: null },
        );

        createCheckout({ ...optionsRef.current, signal: controller.signal }).then(
            (created) => {
                if (cancelled) {
                    created.destroy();
                    return;
                }
                instance = created;
                created.on('warning', onInstanceWarning);
                setState({ key, checkout: created, status: 'ready', error: null });
            },
            (err: unknown) => {
                if (cancelled) {
                    return;
                }
                const error = err as CheckoutError;
                if (error && error.code === ErrorCode.CANCELLED) {
                    return;
                }
                setState({ key, checkout: null, status: 'error', error });
                onErrorRef.current?.(error);
            },
        );

        return () => {
            cancelled = true;
            controller.abort();
            if (instance) {
                destroyedRef.current.add(instance);
                instance.off('warning', onInstanceWarning);
                instance.destroy();
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, deliver]);

    // Runtime updates: push only the changed keys, compared structurally.
    const current = state.key === key ? state.checkout : null;
    useEffect(() => {
        if (!current) {
            return;
        }
        const next = pickUpdatable(optionsRef.current);
        const patch: Partial<Pick<CheckoutProviderOptions, UpdateKey>> = {};
        const sent: UpdateKey[] = [];
        let advanced = false;
        for (const k of UPDATABLE_KEYS) {
            if (!structuralEqual(appliedRef.current[k], next[k])) {
                advanced = true;
                // A value that became undefined has nothing to send (JSON would drop it).
                if (next[k] !== undefined) {
                    (patch as Record<string, unknown>)[k] = next[k];
                    sent.push(k);
                }
            }
        }
        if (!advanced) {
            return;
        }
        const previous = appliedRef.current;
        appliedRef.current = next;
        if (sent.length === 0) {
            return;
        }
        const onFailure = (failure: unknown) => {
            if (destroyedRef.current.has(current)) {
                return;
            }
            // Restore the failed keys so a later render sends them again, unless a newer value
            // has been applied in the meantime.
            const restored = { ...appliedRef.current } as Record<string, unknown>;
            for (const k of sent) {
                if (structuralEqual(appliedRef.current[k], next[k])) {
                    restored[k] = previous[k];
                }
            }
            appliedRef.current = restored as Partial<Pick<CheckoutProviderOptions, UpdateKey>>;
            if (isDevelopment) {
                const code = (failure as { code?: unknown } | null)?.code;
                // Only the error code is logged: never option values or secrets.
                console.warn(
                    `[checkout-sdk-react] updateCheckout failed (code: ${
                        typeof code === 'string' ? code : 'UNKNOWN'
                    }). It will be retried on the next render.`,
                );
            }
        };
        let pending: Promise<unknown>;
        try {
            pending = Promise.resolve(current.updateCheckout(patch));
        } catch (failure) {
            pending = Promise.reject(failure);
        }
        pending.catch(onFailure);
    });

    // paymentMethods is creation-time only: warn once in development when it changes.
    const initialPaymentMethods = useRef(options.paymentMethods);
    const warnedRef = useRef(false);
    useEffect(() => {
        if (
            !warnedRef.current &&
            isDevelopment &&
            !structuralEqual(initialPaymentMethods.current, options.paymentMethods)
        ) {
            warnedRef.current = true;
            console.warn(
                '[checkout-sdk-react] `paymentMethods` is read only when the checkout is created. ' +
                    'Changing it later has no effect.',
            );
        }
    });

    const stale = state.key !== key;
    const checkout = stale ? null : state.checkout;
    const status: CheckoutStatus = stale ? 'loading' : state.status;
    const error = stale ? null : state.error;

    const value = useMemo<CheckoutContextValue>(
        () => ({ checkout, status, error, subscribeWarning }),
        [checkout, status, error, subscribeWarning],
    );

    return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
}

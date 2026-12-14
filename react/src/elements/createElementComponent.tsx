/** @jsxRuntime classic */
/** @jsx React.createElement */
/** @jsxFrag React.Fragment */
import * as React from 'react';
import { forwardRef, useContext, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ForwardedRef } from 'react';
import { ErrorCode } from '@sunbay/checkout-sdk-js';
import type {
    AvailableWallets,
    BlurEvent,
    ChangeEvent,
    CheckoutElement,
    CheckoutError,
    ElementOptions,
    ElementReadyEvent,
    ElementType,
    FocusEvent,
} from '@sunbay/checkout-sdk-js';
import { CheckoutContext } from '../context';
import { isDevelopment } from '../internal/env';
import { structuralEqual } from '../internal/structuralEqual';
import { UPDATABLE_OPTION_KEYS } from './updatableOptions';
import {
    getMerchantIdentifier,
    getMerchantValidation,
    stripMerchantValidation,
    withStableMerchantValidation,
} from './merchantValidation';

/**
 * Props shared by every Element component.
 *
 * - `onReady` is bound to `elementReady` (the iframe is loaded). Field-level `ready` is not
 *   exposed in v1, so the parameter type is `ElementReadyEvent`.
 * - Option changes: only `expressCheckout` accepts live updates, for `paymentMethods`, `layout`
 *   and `buttonHeight`; they are sent through `element.update`. Any other option change, and the
 *   removal of one of those three keys, destroys and recreates the Element (typed input in a card
 *   field is lost).
 * - A failed `element.update` does not throw and does not call `onLoadError`. The Element is
 *   destroyed and recreated with the current options so the iframe never stays out of date (typed
 *   input in a card field would be lost, but only express checkout accepts updates). In
 *   development it also logs a console warning with the error code only.
 */
export interface ElementProps<T> {
    options?: T;
    id?: string;
    className?: string;
    style?: CSSProperties;
    onReady?: (e: ElementReadyEvent) => void;
    onChange?: (e: ChangeEvent) => void;
    onFocus?: (e: FocusEvent) => void;
    onBlur?: (e: BlurEvent) => void;
    onLoadError?: (e: CheckoutError) => void;
    /** expressCheckout only. */
    onAvailabilityChange?: (w: AvailableWallets) => void;
}

type AnyProps = ElementProps<Record<string, unknown>>;

function codeOf(e: unknown): string {
    const code = (e as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : 'UNKNOWN';
}

function assignRef<T>(ref: ForwardedRef<T>, value: T | null): void {
    if (typeof ref === 'function') {
        ref(value);
    } else if (ref) {
        ref.current = value;
    }
}

/** Serialize every option except the updatable keys; a change forces a recreate. */
function recreateKeyOf(options: Record<string, unknown> | undefined, updatable: readonly string[]): string {
    const entries = Object.keys(options ?? {})
        .filter((k) => !updatable.includes(k) && options?.[k] !== undefined)
        .sort()
        .map((k) => [k, options?.[k]]);
    return JSON.stringify(entries);
}

export function createElementComponent(type: ElementType, displayName: string) {
    const updatable = UPDATABLE_OPTION_KEYS[type];

    const Component = forwardRef<CheckoutElement, AnyProps>(function ElementComponent(props, ref) {
        const ctx = useContext(CheckoutContext);
        const checkout = ctx ? ctx.checkout : null;
        const divRef = useRef<HTMLDivElement>(null);
        const propsRef = useRef(props);
        propsRef.current = props;
        const refRef = useRef(ref);
        refRef.current = ref;
        const appliedRef = useRef<Record<string, unknown>>({});
        const elementRef = useRef<CheckoutElement | null>(null);
        const assignedRefRef = useRef<ForwardedRef<CheckoutElement> | null>(null);
        // Bumped when an updatable key is removed, which `update` cannot express.
        const [generation, setGeneration] = useState(0);
        // The callback and merchantIdentifier are creation-only in the SDK: adding, removing or
        // changing them recreates the Element.
        const recreateKey =
            recreateKeyOf(props.options, updatable) + (getMerchantValidation(props.options)
                ? `|mv:${getMerchantIdentifier(props.options) ?? ''}`
                : '');

        useEffect(() => {
            const div = divRef.current;
            if (!checkout || !div) {
                return;
            }
            let cancelled = false;
            // De-duplication of onLoadError: each distinct error (by errorId, or by identity when it
            // has none) is reported once, and the mount rejection is skipped when it mirrors a
            // loadError event that was already reported.
            const reportedIds = new Set<string>();
            const reportedErrors = new WeakSet<object>();
            let loadErrorReported = false;
            const report = (error: CheckoutError, source: 'create' | 'event' | 'mount') => {
                if (cancelled || (source === 'mount' && loadErrorReported)) {
                    return;
                }
                const errorId = (error as { errorId?: unknown } | null)?.errorId;
                if (typeof errorId === 'string') {
                    if (reportedIds.has(errorId)) {
                        return;
                    }
                    reportedIds.add(errorId);
                } else if (error !== null && typeof error === 'object') {
                    if (reportedErrors.has(error)) {
                        return;
                    }
                    reportedErrors.add(error);
                }
                if (source === 'event') {
                    loadErrorReported = true;
                }
                if (codeOf(error) === ErrorCode.ELEMENT_CONFLICT && isDevelopment) {
                    console.error(
                        `[checkout-sdk-react] <${displayName}> could not be created (code: ELEMENT_CONFLICT). ` +
                            'Card Elements are mutually exclusive.',
                    );
                }
                propsRef.current.onLoadError?.(error);
            };

            let element: CheckoutElement;
            try {
                element = checkout.create(
                    type,
                    withStableMerchantValidation(
                        propsRef.current.options,
                        () => getMerchantValidation(propsRef.current.options),
                    ) as ElementOptions | undefined,
                );
            } catch (error) {
                report(error as CheckoutError, 'create');
                return;
            }
            appliedRef.current = { ...(stripMerchantValidation(propsRef.current.options) ?? {}) };
            elementRef.current = element;
            assignedRefRef.current = refRef.current;
            assignRef(refRef.current, element);

            element.on('elementReady', (e) => propsRef.current.onReady?.(e));
            element.on('change', (e) => propsRef.current.onChange?.(e));
            element.on('focus', (e) => propsRef.current.onFocus?.(e));
            element.on('blur', (e) => propsRef.current.onBlur?.(e));
            element.on('loadError', (e) => report(e.error, 'event'));
            if (type === 'expressCheckout') {
                element.on('expressAvailabilityChange', (e) =>
                    propsRef.current.onAvailabilityChange?.(e.availableWallets),
                );
            }

            element.mount(div).catch((error: unknown) => {
                const code = codeOf(error);
                if (code === ErrorCode.CANCELLED || code === ErrorCode.INSTANCE_DESTROYED) {
                    return;
                }
                report(error as CheckoutError, 'mount');
            });

            return () => {
                cancelled = true;
                elementRef.current = null;
                assignRef(assignedRefRef.current, null);
                assignedRefRef.current = null;
                element.destroy();
            };
        }, [checkout, recreateKey, generation]);

        // A different `ref` between renders: release the old one and hand the element to the new one.
        useEffect(() => {
            const assigned = assignedRefRef.current;
            if (!assigned || assigned === ref) {
                return;
            }
            assignRef(assigned, null);
            assignRef(ref, elementRef.current);
            assignedRefRef.current = ref;
        }, [ref]);

        // Updatable option changes: send only the changed keys.
        useEffect(() => {
            const element = elementRef.current;
            if (!element) {
                return;
            }
            const next: Record<string, unknown> = stripMerchantValidation(propsRef.current.options) ?? {};
            const applied = appliedRef.current;
            const patch: Record<string, unknown> = {};
            let changed = false;
            let removed = false;
            updatable.forEach((k) => {
                if (structuralEqual(applied[k], next[k])) {
                    return;
                }
                changed = true;
                if (next[k] === undefined) {
                    removed = true;
                } else {
                    patch[k] = next[k];
                }
            });
            if (!changed) {
                return;
            }
            if (removed) {
                // The runtime merges patches, so a removed key would keep its old value: recreate.
                setGeneration((g) => g + 1);
                return;
            }
            appliedRef.current = { ...next };
            const onFailure = (failure: unknown) => {
                if (elementRef.current !== element) {
                    // Unmounted or already recreated: nothing left to reconcile.
                    return;
                }
                if (isDevelopment) {
                    // Only the error code is logged: never option values.
                    console.warn(
                        `[checkout-sdk-react] <${displayName}> update failed (code: ${codeOf(failure)}). ` +
                            'The Element is recreated with the current options.',
                    );
                }
                // The iframe may not reflect the new options: recreate it from the current props.
                setGeneration((g) => g + 1);
            };
            try {
                Promise.resolve(element.update(patch as Partial<ElementOptions>)).catch(onFailure);
            } catch (failure) {
                onFailure(failure);
            }
        });

        return <div ref={divRef} id={props.id} className={props.className} style={props.style} />;
    });
    Component.displayName = displayName;
    return Component;
}

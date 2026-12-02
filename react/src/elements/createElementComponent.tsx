import { forwardRef, useContext, useEffect, useRef } from 'react';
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
import { structuralEqual } from '../internal/structuralEqual';
import { IMMUTABLE_OPTION_KEYS } from './immutableOptions';

declare const process: { env?: { NODE_ENV?: string } } | undefined;

/**
 * Props shared by every Element component. Field-level `ready` is not exposed in v1:
 * `onReady` is bound to `elementReady` (the iframe is loaded).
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

function isDevelopment(): boolean {
    return typeof process !== 'undefined' && process?.env?.NODE_ENV !== 'production';
}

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

function serialize(options: Record<string, unknown> | undefined, keys: readonly string[]): string {
    return JSON.stringify(keys.map((k) => options?.[k] ?? null));
}

export function createElementComponent(type: ElementType, displayName: string) {
    const immutable = IMMUTABLE_OPTION_KEYS[type];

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
        const recreateKey = serialize(props.options, immutable);

        useEffect(() => {
            const div = divRef.current;
            if (!checkout || !div) {
                return;
            }
            let cancelled = false;
            let reported = false;
            const report = (error: CheckoutError) => {
                if (cancelled || reported) {
                    return;
                }
                reported = true;
                if (codeOf(error) === ErrorCode.ELEMENT_CONFLICT && isDevelopment()) {
                    console.error(
                        `[checkout-sdk-react] <${displayName}> could not be created (code: ELEMENT_CONFLICT). ` +
                            'Card Elements are mutually exclusive.',
                    );
                }
                propsRef.current.onLoadError?.(error);
            };

            let element: CheckoutElement;
            try {
                element = checkout.create(type, propsRef.current.options as ElementOptions | undefined);
            } catch (error) {
                report(error as CheckoutError);
                return;
            }
            appliedRef.current = { ...(propsRef.current.options ?? {}) };
            elementRef.current = element;
            assignRef(refRef.current, element);

            element.on('elementReady', (e) => propsRef.current.onReady?.(e));
            element.on('change', (e) => propsRef.current.onChange?.(e));
            element.on('focus', (e) => propsRef.current.onFocus?.(e));
            element.on('blur', (e) => propsRef.current.onBlur?.(e));
            element.on('loadError', (e) => report(e.error));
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
                report(error as CheckoutError);
            });

            return () => {
                cancelled = true;
                elementRef.current = null;
                assignRef(refRef.current, null);
                element.destroy();
            };
        }, [checkout, recreateKey]);

        // Mutable option changes: send only the changed keys.
        useEffect(() => {
            const element = elementRef.current;
            if (!element) {
                return;
            }
            const next: Record<string, unknown> = propsRef.current.options ?? {};
            const applied = appliedRef.current;
            const patch: Record<string, unknown> = {};
            let changed = false;
            const keys = new Set([...Object.keys(applied), ...Object.keys(next)]);
            keys.forEach((k) => {
                if (immutable.includes(k) || structuralEqual(applied[k], next[k])) {
                    return;
                }
                changed = true;
                if (next[k] !== undefined) {
                    patch[k] = next[k];
                }
            });
            if (!changed) {
                return;
            }
            appliedRef.current = { ...next };
            if (Object.keys(patch).length === 0) {
                return;
            }
            const onFailure = (failure: unknown) => {
                if (isDevelopment()) {
                    // Only the error code is logged: never option values.
                    console.warn(
                        `[checkout-sdk-react] <${displayName}> update failed (code: ${codeOf(failure)}).`,
                    );
                }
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

// Version-agnostic test utility: re-exports the Testing Library API used by the
// suite and provides renderHook on Testing Library versions that lack it (v12,
// used for React 16/17).
import * as rtl from '@testing-library/react';
import { createElement, version as reactVersion } from 'react';
import type { ComponentType, ReactNode } from 'react';

export const { act, cleanup, render, screen, waitFor } = rtl;

/** True when React runs effects twice under Strict Mode (React 18 and 19). Derived from the loaded React. */
export const IS_STRICT_DOUBLE_EFFECT = Number(reactVersion.split('.')[0]) >= 18;

interface RenderHookOptions<Props> {
    initialProps?: Props;
    wrapper?: ComponentType<{ children: ReactNode }>;
}

interface RenderHookResult<Result, Props> {
    result: { current: Result };
    rerender: (props?: Props) => void;
    unmount: () => void;
}

function renderHookFallback<Result, Props>(
    callback: (props: Props) => Result,
    options: RenderHookOptions<Props> = {},
): RenderHookResult<Result, Props> {
    const result = { current: undefined as unknown as Result };
    const Probe = ({ hookProps }: { hookProps: Props }) => {
        result.current = callback(hookProps);
        return null;
    };
    const { wrapper } = options;
    const ui = (props: Props) =>
        wrapper
            ? createElement(wrapper, null, createElement(Probe, { hookProps: props }))
            : createElement(Probe, { hookProps: props });
    const view = rtl.render(ui(options.initialProps as Props));
    return {
        result,
        rerender: (props) => view.rerender(ui(props as Props)),
        unmount: () => view.unmount(),
    };
}

type RenderHook = <Result, Props = undefined>(
    callback: (props: Props) => Result,
    options?: RenderHookOptions<Props>,
) => RenderHookResult<Result, Props>;

export const renderHook: RenderHook =
    (rtl as unknown as { renderHook?: RenderHook }).renderHook ?? renderHookFallback;

import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { describe, expect, it } from 'vitest';
import { version } from '../src/index';
import { IS_STRICT_DOUBLE_EFFECT, render, renderHook } from './support/rtl';

const expectedMajor = Number(process.env.REACT_VERSION ?? '18');

describe('react package scaffold', () => {
    it('exports a version string', () => {
        expect(typeof version).toBe('string');
        expect(version.length).toBeGreaterThan(0);
    });

    it('renders a div with react-dom', () => {
        const view = render(<div data-testid="x">hello</div>);
        expect(view.container.querySelector('div')?.textContent).toBe('hello');
        view.unmount();
    });
});

describe('react version matrix', () => {
    it('loads the requested React and ReactDOM', () => {
        expect(Number(React.version.split('.')[0])).toBe(expectedMajor);
        expect(Number(ReactDOM.version.split('.')[0])).toBe(expectedMajor);
    });

    it('derives strict double effects from the loaded React', () => {
        expect(IS_STRICT_DOUBLE_EFFECT).toBe(expectedMajor >= 18);
    });

    it('runs hooks on a single React copy (no Invalid hook call)', () => {
        const { result } = renderHook(() => {
            const [n] = React.useState(7);
            return n;
        });
        expect(result.current).toBe(7);
    });
});

import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { version } from '../src/index';

describe('react package scaffold', () => {
    it('exports a version string', () => {
        expect(typeof version).toBe('string');
        expect(version.length).toBeGreaterThan(0);
    });

    it('renders a div with react-dom', () => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        const container = document.createElement('div');
        const root = createRoot(container);
        act(() => {
            root.render(<div data-testid="x">hello</div>);
        });
        expect(container.querySelector('div')?.textContent).toBe('hello');
        act(() => root.unmount());
    });
});

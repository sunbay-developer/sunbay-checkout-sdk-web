import { describe, expect, it } from 'vitest';
import { version } from '../src/index';
import { render } from './support/rtl';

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

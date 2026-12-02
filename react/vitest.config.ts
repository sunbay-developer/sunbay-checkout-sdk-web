import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// REACT_VERSION selects the React under test. Each version is installed under an
// aliased devDependency name (react-16, react-dom-16, ...).
const SUFFIX: Record<string, string> = { '16': '16', '17': '17', '18': '18', '19': '19' };
const reactVersion = process.env.REACT_VERSION ?? '18';
const suffix = SUFFIX[reactVersion];
if (!suffix) throw new Error(`Unsupported REACT_VERSION: ${reactVersion}`);

const nm = (name: string) => fileURLToPath(new URL(`./node_modules/${name}`, import.meta.url));
const resolveReactPreload = fileURLToPath(new URL('./test/support/react-resolve.cjs', import.meta.url));

export default defineConfig({
    esbuild: { jsx: 'automatic' },
    resolve: {
        alias: [
            { find: /^react(\/.*)?$/, replacement: `${nm(`react-${suffix}`)}$1` },
            { find: /^react-dom(\/.*)?$/, replacement: `${nm(`react-dom-${suffix}`)}$1` },
            ...(suffix === '16' || suffix === '17'
                ? [{ find: '@testing-library/react', replacement: nm('@testing-library/react-12') }]
                : []),
        ],
    },
    test: {
        include: ['test/**/*.test.{ts,tsx}'],
        environment: 'jsdom',
        setupFiles: ['test/setup.ts'],
        env: { REACT_VERSION: reactVersion },
        // The preload hook (react-resolve.cjs) only works with child processes: it needs
        // pool 'forks' so execArgv --require applies. test/setup.ts throws if it did not run.
        pool: 'forks',
        poolOptions: { forks: { execArgv: ['--require', resolveReactPreload] } },
        typecheck: { enabled: true, include: ['test/**/*.test-d.ts'] },
        coverage: {
            provider: 'v8',
            include: ['src/**'],
            reporter: ['text', 'html'],
            thresholds: { lines: 90, branches: 90 },
        },
    },
});

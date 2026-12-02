/**
 * Bundle the React harness app (react-app.tsx) into react.mjs, served at /harness/react.mjs.
 * React, react-dom, @sunbay/checkout-sdk-react and @sunbay/checkout-sdk-js resolve through
 * node_modules to the built `dist` of the workspace packages, so build them first
 * (`pnpm run build` at the repo root).
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export async function buildReactHarness() {
    await build({
        entryPoints: [join(here, 'react-app.tsx')],
        outfile: join(here, 'react.mjs'),
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2020',
        jsx: 'transform',
        sourcemap: false,
        logLevel: 'warning',
        define: { 'process.env.NODE_ENV': '"development"' },
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await buildReactHarness();
}

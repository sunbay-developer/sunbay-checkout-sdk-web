import { defineConfig } from 'tsup';
import pkg from './package.json';

// Inject this package's package.json version at build time (see __SDK_VERSION__ in src/index.ts).
export default defineConfig({
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        '@sunbay/checkout-sdk-js',
        '@sunbay/checkout-sdk-protocol',
    ],
    banner: { js: '"use client";' },
    define: {
        __SDK_VERSION__: JSON.stringify(pkg.version),
    },
    outExtension({ format }) {
        return { js: format === 'esm' ? '.mjs' : '.cjs' };
    },
});

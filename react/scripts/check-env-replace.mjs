// Verifies that bundlers can statically replace the dev-mode check: bundling dist/index.mjs with
// NODE_ENV=production must drop the development warnings, NODE_ENV=development must keep them.
//
// esbuild replaces `process.env.NODE_ENV` but does not fold `typeof process !== "undefined" && false`
// (webpack, Rollup and terser do). To emulate a folding bundler, the check treats the `typeof
// process` guard as true (a browser bundle with a `process` shim) and tree-shakes with Rollup.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { rollup } from 'rollup';

const entry = fileURLToPath(new URL('../dist/index.mjs', import.meta.url));
const externals = ['react', 'react-dom', '@sunbay/checkout-sdk-js', '@sunbay/checkout-sdk-protocol'];
const markers = ['[checkout-sdk-react]'];

async function bundle(nodeEnv) {
    const result = await build({
        entryPoints: [entry],
        bundle: true,
        write: false,
        minify: false,
        format: 'esm',
        platform: 'browser',
        external: externals,
        define: { 'process.env.NODE_ENV': JSON.stringify(nodeEnv) },
        logLevel: 'silent',
    });
    const text = result.outputFiles[0].text;
    if (text.includes('process.env')) {
        throw new Error(`NODE_ENV=${nodeEnv}: "process.env" was not replaced by the bundler define`);
    }
    return text;
}

async function fold(text) {
    const guard = 'typeof process !== "undefined"';
    const folded = text.split(guard).join('true');
    const bundle = await rollup({
        input: 'entry',
        external: externals,
        onwarn() {},
        plugins: [
            {
                name: 'inline-entry',
                resolveId: (id) => (id === 'entry' ? id : null),
                load: (id) => (id === 'entry' ? folded : null),
            },
        ],
    });
    const { output } = await bundle.generate({ format: 'esm' });
    return output[0].code;
}

// esbuild also replaces `process?.env?.NODE_ENV`, but webpack's DefinePlugin does not: require the
// plain member expression in the shipped code so every bundler can replace it.
const shipped = readFileSync(entry, 'utf8');
if (/process\?\./.test(shipped) || /\?\.\s*NODE_ENV/.test(shipped) || !shipped.includes('process.env.NODE_ENV')) {
    console.error('check-env-replace: dist must read NODE_ENV as `process.env.NODE_ENV` (no optional chaining)');
    process.exit(1);
}
let prod;
let dev;
try {
    prod = await fold(await bundle('production'));
    dev = await fold(await bundle('development'));
} catch (e) {
    console.error(`check-env-replace: ${e.message}`);
    process.exit(1);
}
const problems = [];
for (const m of markers) {
    if (prod.includes(m)) problems.push(`production bundle still contains "${m}" (dev code not eliminated)`);
    if (!dev.includes(m)) problems.push(`development bundle lost "${m}"`);
}
if (problems.length > 0) {
    console.error(`check-env-replace:\n  ${problems.join('\n  ')}`);
    process.exit(1);
}
console.log('check-env-replace: production bundle has no dev warnings; development bundle keeps them');

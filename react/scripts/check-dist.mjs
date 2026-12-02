// Fails the build when the JSX runtime reaches dist. react/jsx-runtime does not exist
// before React 16.14, so the library must use the classic runtime (see the pragmas in
// the JSX source files).
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const forbidden = ['jsx-runtime', 'jsx-dev-runtime'];
const bad = [];
let checked = 0;

for (const name of readdirSync(dist)) {
    if (!['.mjs', '.cjs', '.js'].includes(extname(name))) continue;
    checked++;
    const text = readFileSync(join(dist, name), 'utf8');
    for (const word of forbidden) {
        if (text.includes(word)) bad.push(`${name} contains "${word}"`);
    }
}

if (checked === 0) {
    console.error('check-dist: no .mjs/.cjs/.js files found in dist');
    process.exit(1);
}
if (bad.length > 0) {
    console.error(`check-dist: JSX runtime reached dist:\n  ${bad.join('\n  ')}`);
    process.exit(1);
}
console.log(`check-dist: ${checked} files free of jsx-runtime`);

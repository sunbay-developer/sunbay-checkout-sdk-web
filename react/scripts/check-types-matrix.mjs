// Compiles test-types/consumer.tsx against the BUILT dist/index.d.ts with each supported
// @types/react major (aliased devDependencies @types/react-16 ... @types/react-19).
// skipLibCheck is off on purpose: an unresolved global such as `JSX` or `React.JSX` inside the
// published .d.ts is only reported when declaration files are checked.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const versions = (process.env.TYPES_VERSIONS ?? '16 17 18 19').split(' ');

if (!existsSync(at('dist/index.d.ts'))) {
    console.error('check-types-matrix: dist/index.d.ts is missing; run the build first');
    process.exit(1);
}

let failed = false;
for (const v of versions) {
    const config = at(`test-types/tsconfig.types-${v}.json`);
    writeFileSync(
        config,
        JSON.stringify(
            {
                compilerOptions: {
                    target: 'ES2020',
                    module: 'ESNext',
                    moduleResolution: 'Bundler',
                    lib: ['ES2020', 'DOM'],
                    jsx: 'react',
                    strict: true,
                    noEmit: true,
                    skipLibCheck: false,
                    types: [],
                    baseUrl: '..',
                    paths: {
                        react: [`node_modules/@types/react-${v}`],
                        'react-dom': [`node_modules/@types/react-dom-${v}`],
                    },
                },
                files: ['consumer.tsx'],
            },
            null,
            4,
        ),
    );
    try {
        const r = spawnSync('pnpm', ['exec', 'tsc', '-p', config], { cwd: root, encoding: 'utf8' });
        if (r.status !== 0) {
            failed = true;
            console.error(`types-matrix: FAILED with @types/react ${v}\n${r.stdout}${r.stderr}`);
        } else {
            console.log(`types-matrix: @types/react ${v} OK`);
        }
    } finally {
        rmSync(config, { force: true });
    }
}
process.exit(failed ? 1 : 0);

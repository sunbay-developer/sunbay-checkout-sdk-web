import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Guard: the react entry must re-export every public name (value or type) of the js entry,
 * except the explicit exclusions below. A new js export fails this test until react re-exports
 * it or the exclusion list is updated on purpose.
 */
const EXCLUDED = new Set([
    'TransportFactory',
    'InstanceTransport',
    'ElementTransport',
    'CheckoutInstanceOptions',
    'CheckoutElementOptions',
    'createCheckout',
    'version',
]);

function exportNames(entry: string): string[] {
    const program = ts.createProgram([entry], {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.React,
        skipLibCheck: true,
        noEmit: true,
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(entry);
    if (!source) {
        throw new Error(`cannot load ${entry}`);
    }
    const moduleSymbol = checker.getSymbolAtLocation(source);
    if (!moduleSymbol) {
        throw new Error(`${entry} is not a module`);
    }
    return checker.getExportsOfModule(moduleSymbol).map((s) => s.getName());
}

// Building a TypeScript program for both entries takes a few seconds.
describe('react entry re-exports the js public surface', { timeout: 30_000 }, () => {
    const jsEntry = resolve(process.cwd(), '../js/src/index.ts');
    const reactEntry = resolve(process.cwd(), 'src/index.ts');

    it('every js export is re-exported or explicitly excluded', () => {
        const js = exportNames(jsEntry);
        const react = new Set(exportNames(reactEntry));
        expect(js.length).toBeGreaterThan(40);
        const missing = js.filter((name) => !EXCLUDED.has(name) && !react.has(name));
        expect(missing).toEqual([]);
    });

    it('the exclusion list contains only names that still exist in js', () => {
        const js = new Set(exportNames(jsEntry));
        const stale = [...EXCLUDED].filter((name) => !js.has(name));
        expect(stale).toEqual([]);
    });
});

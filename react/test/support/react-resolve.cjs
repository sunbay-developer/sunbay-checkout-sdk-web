// Preloaded into every vitest worker (see vitest.config.ts). Pins every native
// require('react' | 'react-dom[/...]') - including those made from inside
// node_modules, e.g. by react-dom or @testing-library - to the React version
// under test, so that pnpm peer resolution cannot mix two React copies.
const Module = require('node:module');
const path = require('node:path');

const dirs = {
    '16': 'react-16',
    '17': 'react-17',
    '18': 'react-18',
    '19': 'react-19',
};
const suffix = dirs[process.env.REACT_VERSION || '18'];
if (!suffix) throw new Error(`Unsupported REACT_VERSION: ${process.env.REACT_VERSION}`);
const nm = path.join(__dirname, '..', '..', 'node_modules');
const dom = suffix.replace('react', 'react-dom');

// Flag read by test/setup.ts to prove this hook ran in the worker.
globalThis.__REACT_RESOLVE_HOOK__ = true;

const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
    let mapped = request;
    if (request === 'react' || request.startsWith('react/')) {
        mapped = path.join(nm, suffix, request.slice('react'.length));
    } else if (request === 'react-dom' || request.startsWith('react-dom/')) {
        mapped = path.join(nm, dom, request.slice('react-dom'.length));
    }
    return original.call(this, mapped, ...rest);
};

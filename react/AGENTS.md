# AGENTS.md — react (@sunbay/checkout-sdk-react)

React bindings for the browser JS SDK `@sunbay/checkout-sdk-js`: a Provider that owns the
`CheckoutInstance`, hooks, and one component per Element. Read the repo-root `AGENTS.md` first.

> **JS ↔ React sync (mandatory).** Any change to `js/` or `protocol/` must be assessed for this
> package. The full rule, triggers, required commands and the `React impact:` commit line are in
> the repo-root `AGENTS.md` §7.

---

## 1. Purpose and structure

- `js` is a **peerDependency** (`workspace:^`, packed as `^<version>`), so a merchant has one copy
  of the js SDK. Versions are lockstep with `protocol` and `js`.
- Layout:
  - `src/index.ts` — public entry and the only export surface.
  - `src/CheckoutProvider.tsx`, `src/context.ts` — instance lifecycle (create, cancel via `signal`,
    destroy, identity change, warning buffering).
  - `src/hooks/` — `useCheckout`, `useCheckoutEvent`, `useConfirm`.
  - `src/elements/` — `createElementComponent.tsx`, the Element components, and
    `updatableOptions.ts` (`UPDATABLE_OPTION_KEYS`, mirrors the hosted runtime's `updateElement`
    whitelist).
  - `src/internal/` — `parity.ts` (type-level exhaustiveness against js), `structuralEqual.ts`.
  - `test/` — Vitest + jsdom + Testing Library; `test/exports.test.ts` is the export-surface test,
    `test/parity.test.tsx` the parity tests.
  - `scripts/check-dist.mjs` (build output check), `scripts/test-matrix.sh` (React version matrix).
  - `docs/api.md` — API reference including the js-to-react capability table.

## 2. Commands (from the repo root)

```bash
pnpm --filter @sunbay/checkout-sdk-react run build          # tsup, then scripts/check-dist.mjs
pnpm --filter @sunbay/checkout-sdk-react run type-check
pnpm --filter @sunbay/checkout-sdk-react run test
pnpm --filter @sunbay/checkout-sdk-react run test:matrix    # React 16.14 / 17 / 18 / 19
pnpm --filter @sunbay/checkout-sdk-react run test:coverage
```

Build `protocol` and `js` first (`pnpm run build` does it in order).

## 3. Rules

- **React range `>=16.9 <20`.** Library code may only use React APIs available in 16.8 (no
  `useId`, `useSyncExternalStore`, `useTransition`, `use`, and so on). The lower bound is 16.9
  only because async `act` needs it for tests.
- **Classic JSX runtime.** Every source file containing JSX starts with the pragma block
  `/** @jsxRuntime classic */`, `/** @jsx React.createElement */`, `/** @jsxFrag React.Fragment */`
  and imports `React`, so the build does not need `react/jsx-runtime` (absent in 16.9 to 16.13).
- **`"use client"`** is added as a banner by `tsup.config.ts` so Next.js App Router treats the
  bundle as client code. Keep it.
- **PCI.** Never carry, log or store card data. React only relays options, events and results;
  card fields stay inside the hosted iframe.
- **English only** in `src/`, `test/`, comments, JSDoc and in-code strings. Check:
  `grep -rl $'[\u4e00-\u9fff]' react/src react/test` must print nothing.
- **Tests must pass on the whole matrix** (`test:matrix`) when react code, peer ranges or test
  utilities change, not only on the default React 18.
- Do not import from `js/src` or `protocol/src`; import from the package names.

## 4. Sync rule and the capability table

Follow the repo-root `AGENTS.md` §7 for every js or protocol change. To update the capability table
in `docs/api.md` (section "js to react capability table"): add a row for each new js capability
(option, method, event, Element type, error code) naming how React exposes it (prop, hook, `ref`,
re-export, or "not exposed in v1" with the alternative). Remove or rename rows when js removes or
renames the capability. Also update the "Updatable options" section when `UPDATABLE_OPTION_KEYS`
changes, `README.md`, and `CHANGELOG.md` under `[Unreleased]`.

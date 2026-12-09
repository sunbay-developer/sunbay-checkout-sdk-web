# AGENTS.md — checkout-sdk-web

This file provides project information, architectural constraints, and workflow
rules for all AI agents working in the `checkout-sdk-web` repository. **Read it
in full before starting any task, and follow it strictly.**

> This repository is the standalone git repo for the public **Web** SDK. It sits
> **alongside but separate from** the consumer `checkout` (Next.js hosted
> runtime, at `../../web/checkout/checkout-hosted`). Changes here must not directly modify the
> `checkout` repo. The Checkout capability map is `meta/wiki/capabilities/checkout.md` (from the workspace root).
> **Native SDKs are not in this repo**: they live in sibling repositories
> (`../checkout-sdk-ios`, `../checkout-sdk-android` which is still empty; the iOS demo app is in `../../web/checkout/showcase/sdk-for-ios`), each as its own repository.
> This repo covers Web only (protocol + js + react).

---

## 1. Repository overview

This repository is itself a **pnpm workspace** (workspace root = repo root:
`package.json` + `pnpm-workspace.yaml`).

```
checkout-sdk-web/
├── protocol/   → @sunbay/checkout-sdk-protocol   # SDK ↔ hosted-runtime protocol contract (single source of truth)
├── js/         → @sunbay/checkout-sdk-js          # Merchant-facing browser JS SDK (createCheckout entry point)
├── react/      → @sunbay/checkout-sdk-react       # React bindings (provider, hooks, Element components)
└── docs/       → plans / specs
```

- `react/` is implemented and is a workspace member (`pnpm-workspace.yaml`). It has a
  `peerDependency` on `@sunbay/checkout-sdk-js` (`workspace:^`, replaced by `^<version>` at pack time)
  and is versioned in lockstep with the other two packages. See `react/AGENTS.md`.
- `test-e2e/` is a fourth workspace member (private, not published).
- Default branch is `main`.

---

## 2. Architectural constraints (understand these first)

- **Protocol source of truth** = `protocol/src/` (package
  `@sunbay/checkout-sdk-protocol`). The protocol is the single contract between
  the SDK and the hosted runtime, with **zero reverse dependencies** (protocol
  depends on neither js nor runtime).
- There are two kinds of consumers:
  - `js` (`@sunbay/checkout-sdk-js`) — **same repo**, consumes protocol via the
    pnpm workspace local link (`workspace:*`) during development.
  - `checkout` (`src/sdk-runtime`) — **cross-repo**, can only consume the
    **published npm package** `@sunbay/checkout-sdk-protocol`; it cannot join
    this workspace.
  - Native SDKs (separate repos) — if they talk to the hosted runtime, they must
    also honor the protocol version `PROTOCOL_MAJOR` and the security
    constraints, consuming the published protocol package (or an equivalent
    contract in their language).
- **The real compatibility boundary is the runtime protocol version
  `PROTOCOL_MAJOR` (checked at handshake), not the npm version number.** The SDK
  and runtime deploy independently and their live versions may differ; breaking
  protocol changes **must bump major** and reject incompatible peers at the
  handshake.
- **Security constraint (PCI)**: the protocol envelope and every SDK layer
  **never carry card data** (plaintext or ciphertext). Card data is encrypted
  locally with an RSA public key only inside the hosted-runtime page and sent
  directly to the backend.
- **English-only code (mandatory)**: all code in this repo — identifiers, **comments,
  JSDoc, test `describe`/`it` descriptions, and in-code strings** — **must be in
  English**. This SDK is an outward-facing published package; Chinese is not
  allowed in `protocol/` and `js/` sources/tests/config. Exceptions: Markdown
  docs (`docs/`, `*.md`, specs) are not bound by this rule. The `test-e2e/`
  suite is test infrastructure (not published) and also uses English code and
  comments. When editing or adding code, write English
  comments/JSDoc; do not introduce Chinese. Quick residual check:
  `grep -rl $'[\u4e00-\u9fff]' protocol/src js/src js/test` should return nothing.

### Historical note (deprecated)
Early on, `protocol/scripts/sync-protocol.mjs` copied the protocol source into
two in-repo copies to work around Turbopack's handling of out-of-repo symlinks.
Once the protocol was published to npm, that script and the copies were removed
in favor of a package dependency + workspace local link. **Do not reintroduce
source copies or the sync script.**

---

## 3. Development workflow (pnpm workspace)

This repo uses **pnpm** (9+ recommended). Run all commands from the **repo root**.

```bash
pnpm install                 # install deps; generates pnpm-lock.yaml, symlinks protocol into js

# Aggregate scripts (root package.json)
pnpm run build               # build protocol, then js, then react (order matters)
pnpm run type-check          # type-check protocol, js and react
pnpm run test                # test protocol, js and react

# Per-package filters
pnpm --filter @sunbay/checkout-sdk-protocol run build
pnpm --filter @sunbay/checkout-sdk-js run type-check
pnpm --filter @sunbay/checkout-sdk-js run test
pnpm --filter @sunbay/checkout-sdk-js run build
pnpm --filter @sunbay/checkout-sdk-react run build          # tsup + scripts/check-dist.mjs
pnpm --filter @sunbay/checkout-sdk-react run test
pnpm --filter @sunbay/checkout-sdk-react run test:matrix    # React 16.14 / 17 / 18 / 19
pnpm --filter @sunbay/checkout-sdk-react run test:coverage
```

- **Local integration**: `js` depends on
  `@sunbay/checkout-sdk-protocol: "workspace:*"`, always pointing to the local
  `protocol`. Change the protocol → `build protocol` → js picks it up
  immediately, **no npm publish, no npm link**.
- **Build order**: `js` depends on protocol's `dist`, and `react` depends on both `dist`
  folders (types and artifacts). CI/scripts must build protocol, then js, then react.
- **Long-running processes** (watch / dev) are started manually by the user; the
  agent must not start them in the background. **Exception: real e2e runs.** Before running
  `test-e2e`, the agent checks whether the hosted runtime is up on `:3000`
  (`curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/healthz`). If not, it starts
  `npm run serve:dev` in `checkout-hosted/` itself (a production-shaped build served by `next start`,
  not `npm run dev`), waits for `/healthz`, runs the suite, and stops the server afterwards,
  but only a server it started. See `test-e2e/RUNNING.md` §2.

---

## 4. Publishing / versioning (semver + PROTOCOL_MAJOR)

- The three packages `@sunbay/checkout-sdk-protocol` / `@sunbay/checkout-sdk-js` /
  `@sunbay/checkout-sdk-react` publish to the official registry
  (`https://registry.npmjs.org`), all with `publishConfig.access = public`.
- **Lockstep versioning (mandatory)**: the three packages **always share the same
  version number**. When any package is released, all three are bumped to the same
  version and published together (a package with no changes still gets bumped
  along). Benefit: you only have to remember one version, `react@x ⇄ js@x ⇄
  protocol@x` is obvious at a glance. js's `dependencies` pins the same-version
  protocol, and react's `peerDependencies` range for js becomes `^<version>`.
- **One-command release (fixed script)**: `pnpm release <version>` (=
  `bash scripts/release.sh`). The script automatically: bumps all three package
  versions → build (protocol → js → react) → type-check + test gate → **phase 1:**
  `pnpm pack` and check every tarball (no `workspace:` left, js depends on the same-version protocol,
  react's js peer is `^<version>`) → **phase 2:** publish, in the order protocol → js → react. A failed
  check stops the release before anything is published.
  Dry-run: `pnpm release <version> --dry-run` (build + pack validation only, no
  actual publish; it temporarily edits the package.json versions, then restore
  them afterward with `git checkout protocol/package.json js/package.json react/package.json`).
  Optional `--tag <name>` (any order with `--dry-run`, after the version) passes
  `--tag <name>` to `npm publish`; omitted = default `latest`. Recommended
  two-step rollout: publish with `--tag next`, then after the hosted runtime is
  deployed promote with `npm dist-tag add <pkg>@<version> latest --registry
  https://registry.npmjs.org` (for all three packages). Dry-run prints the exact
  token-less publish command.
  Follow-up after release: `bash scripts/post-release.sh <version> [--refs <ID>]` commits the
  version bumps of all three packages on `chore/release-<version>` and, in `checkout-hosted`, bumps
  `@sunbay/checkout-sdk-protocol` to `^<version>` on its own branch (official registry, lint and tests
  run, lockfile committed). It then adds the published js browser script to hosted's
  `sdk-js-versions.json` (version and sha384 SRI taken from the npm tarball) in a second commit, so
  hosted serves it at `https://checkout.sunbay.us/assets/sdk-js/<version>/index.global.js`. Hosted
  never removes or edits an existing entry. Merchants are told to use npm first; the script URL is
  a supplement with a fixed version and SRI, and there is no `latest` alias. It only commits; push and merge each repository with `make mr REPO=<id>`
  from the workspace root. Then tell merchants who use React to upgrade
  `@sunbay/checkout-sdk-react` and `@sunbay/checkout-sdk-js` together (react's js peer range is `^<version>`).
- **Correct publishing procedure (the script wraps this; when publishing by hand
  you must follow it exactly, otherwise it will fail)**:
  - **Do not run `pnpm publish` directly**: this machine's global `~/.npmrc` has
    `registry` pointing at the Taobao mirror (`registry.npmmirror.com`,
    read-only), so `pnpm publish` would wrongly target the mirror and return
    401/404.
  - **Do not run `npm publish` directly (for js)**: js depends on
    `@sunbay/checkout-sdk-protocol: workspace:*`, and `npm publish` does not
    replace `workspace:*`, so a merchant's `npm install` cannot resolve it.
  - **Correct approach = `pnpm pack` + `npm publish <tarball>`**: `pnpm pack`
    automatically replaces `workspace:*` with the actual published version and
    produces a tarball; then publish that tarball with explicit arguments:
    `npm publish <tgz> --registry https://registry.npmjs.org --//registry.npmjs.org/:_authToken="$SUNBAY_NPM_TOKEN" --access public`.
    The same applies to react: its js peer `workspace:^` is replaced by `^<version>` by `pnpm pack`.
    (The protocol may take a few minutes to appear in `npm view` due to index
    propagation delay; this is normal.)
- **semver discipline**:
  - Any **breaking protocol change** in protocol (removing/altering envelope
    fields, commands, events, or error-code semantics) → **bump major** and bump
    `PROTOCOL_MAJOR` in sync; the runtime handshake rejects incompatible peers.
  - Backward-compatible additions → minor; fixes/docs → patch.
  - Backward-compatible additions bump the minor, even before 1.0. The next release after
    the `feature/react-sdk` branch must be at least **0.5.0**: it adds js `signal`,
    `CANCELLED`, the unmount behavior change and the new react package. Runtime compatibility
    is ultimately decided by the handshake `PROTOCOL_MAJOR`.
  - `scripts/release.sh` refuses a target version that is not greater than the latest
    published `protocol` or `js` version (checked with `npm view` against the official
    registry; an unpublished `react` is fine). `--skip-version-check` skips only that
    network check (for offline dry runs); never use it for a real release.
- **Publishing token**: environment variable `SUNBAY_NPM_TOKEN` (granular token,
  Read and write + Bypass 2FA). **Never print, commit, or write the token value
  into the repo/logs.** The script passes it via the command-line
  `--//registry.npmjs.org/:_authToken=` argument and never persists an `.npmrc`
  (if you write one temporarily, delete it immediately after publishing).
- **Cross-repo `checkout` always consumes the published registry package** (not
  a symlink), which is safest for Turbopack. After publishing a new version,
  `checkout` must bump the dependency range + `npm install --registry
  https://registry.npmjs.org` (bypassing the mirror) to lock the lockfile, so
  that CI / clean environments can install it with `npm ci`.

### Local on-device (real-device) testing

Real-device tests live in [`test-e2e/`](./test-e2e/README.md) (Playwright). They
drive the published SDK build inside a standalone merchant-page harness against
the hosted runtime, covering embedding modes, element combinations / mutual
exclusion, theming (colorScheme / appearance.variables / appearance.rules, both
at init and runtime), express wallet options, the card payment flow, and the PCI
card-isolation invariant.

```bash
# 1) checkout hosted runtime on :3000. Use serve:dev (production-shaped build), NOT `npm run dev`:
#    the dev server double-mounts under Strict Mode and the SDK handshake can time out.
#    The agent starts/stops it itself for real e2e runs (see the long-running-processes rule above).
cd ../../web/checkout/checkout-hosted && npm run serve:dev      # :3000
# 2) build the SDK artifacts the harness loads (IIFE dist/index.global.js)
pnpm --filter @sunbay/checkout-sdk-js run build
# 3) configure sandbox credentials (first time): cp test-e2e/.env.example test-e2e/.env.local and fill them in
# 4) run the suite (the test backend on :8090 is auto-started by Playwright)
pnpm test:e2e                            # or, inside test-e2e/, pnpm test / test:p0 / --grep ...
```

The cross-origin setup (:3000 hosted vs :8090 merchant-page harness) genuinely
exercises the SDK's postMessage / origin validation / cross-iframe channels.
See `test-e2e/RUNNING.md` for priority/condition filtering and the AI regression
loop.

---

## 5. Git conventions

- Standalone git repo, default branch `main`. **Do not develop directly on
  `main`**; open `feature/<scope>`, `fix/<scope>`, or `chore/<scope>` branches
  per team conventions.
- Do not commit unless the user explicitly asks; when committing, `git add`
  precise files — **never `git add .`**.
- Commit messages (and PR titles and descriptions) are in **English**, in Conventional
  Commits format (`<type>(<scope>): <subject>`), as for every frontend repository.
- Files that may contain secrets (`.env*`, credentials, token-bearing npmrc)
  **must not be committed**.
- Push the working branch by default; do not push directly to `main`.

---

## 6. Sub-package doc index

| Sub-package | AGENTS.md |
|---|---|
| Protocol contract (source of truth) | `protocol/AGENTS.md` |
| Browser JS SDK | `js/AGENTS.md` |
| React SDK | `react/AGENTS.md` |
| JS ↔ React sync rule | this file, §7 |
| React API reference | `react/docs/api.md` |
| Execution plan / spec | `docs/sdk-workspace-publish-plan.md` |
  

---

## 7. JS ↔ React sync (mandatory)

**Any change to `js/` or `protocol/` must first be assessed for its impact on `react/`. The
change must either sync `react/` in the same task or record explicitly why there is no impact.**

### Triggers (any one means there is impact and `react/` must be handled)

1. Adding, removing or renaming a `createCheckout` option, a method, event, `ElementType`,
   `ElementOptions` field, `ErrorCode` or `WARNING_CODES` entry of `CheckoutInstance` /
   `CheckoutElement`.
2. Changing any behavior semantics: the `confirm` resolve / reject / `pending` rules, mutual
   exclusion rules, which fields can be updated at runtime (`update` / `updateCheckout`), event
   payloads, destroy and idempotency semantics, the `mount` timeout.
3. A protocol change: `PROTOCOL_MAJOR`, commands, events, Element types.
4. A change in the exports of public types.
5. A build or publishing change: versions, peer ranges, `scripts/release.sh`.

### Sync actions

- Update the components, hooks, types and re-exports in `react/`.
- Update the js-to-react capability table in `react/docs/api.md`.
- Add or change react tests, especially the parity tests and the export-surface test.
- Decide whether an e2e harness case is needed.
- Update `react/README.md`, `react/docs/api.md` and the `CHANGELOG`.
- For a breaking change, also assess react's semver and release it in the lockstep release.
- State `React impact: updated | none (<reason>)` in the commit body (or the PR description).

### Required before finishing

```bash
pnpm run build && pnpm run type-check && pnpm run test        # includes react
pnpm --filter @sunbay/checkout-sdk-react run test:matrix       # when react code, peer ranges or test utilities change
```

A failing parity test or export-surface test must not be merged.

### Mechanical guards that exist today

- Type-level exhaustiveness in `react/src/internal/parity.ts`: records keyed by js `ElementType`
  and event names fail `tsc` when js adds a member that react has not classified.
- The export-surface test `react/test/exports.test.ts`: fails when the public exports of
  `@sunbay/checkout-sdk-react` change unnoticed.
- The parity tests (`react/test/parity.test.tsx`) check react against the js capability set.
- `UPDATABLE_OPTION_KEYS` (`react/src/elements/updatableOptions.ts`) mirrors the `updateElement`
  whitelist of the hosted runtime (`src/sdk-runtime/Orchestrator.ts` in checkout-hosted).
- `react/scripts/check-dist.mjs` (runs at the end of the react build) validates the built output.
- Options drift guard: `CREATE_OPTION_KINDS` in `react/src/internal/parity.ts` classifies every
  key of js `CreateCheckoutOptions` (identity / updatable / creationOnly / internal). A new js
  option fails `react` `tsc` until classified, and the Provider derives its identity and update
  key lists from this table.
- Entry re-export guard: `react/test/entry-parity.test.ts` fails when the js entry exports a name
  (value or type) that the react entry neither re-exports nor lists in its explicit exclusion
  list (`TransportFactory`, `InstanceTransport`, `ElementTransport`, `CheckoutInstanceOptions`,
  `CheckoutElementOptions`, `createCheckout`, `version`).
- `react/scripts/check-env-replace.mjs` (build) proves bundlers can drop the dev-only warnings,
  and `react/scripts/check-types-matrix.mjs` (`test:types-matrix`, part of `test:matrix`)
  compiles the built `.d.ts` against `@types/react` 16 to 19.

### Reverse rule (hosted runtime)

If the hosted runtime changes which Elements or option keys `updateElement` supports, update
`UPDATABLE_OPTION_KEYS` in the same change set (or open the follow-up in this repo before the
runtime is deployed), and update the "Updatable options" section of `react/docs/api.md`.

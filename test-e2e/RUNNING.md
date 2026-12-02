# Running guide (RUNNING.md)

> How to start the environment, run the real-device e2e suite, read results, and
> the AI regression loop. For the spec see `README.md` / `harness-design.md` /
> `test-cases.md`.

---

## 1. One-time setup

```bash
# From the SDK repo root (checkout-sdk-web/), install workspace deps (incl. test-e2e)
pnpm install

# Build the SDK IIFE artifact (the harness loads js/dist/index.global.js via <script>)
pnpm --filter @sunbay/checkout-sdk-js run build
# For C11 (React harness) build every package: the React bundle resolves
# @sunbay/checkout-sdk-react and @sunbay/checkout-sdk-js from their dist
pnpm run build

# Install the Playwright browser (Chromium)
pnpm --filter @sunbay/checkout-sdk-e2e run install:browsers
```

Configure the sandbox merchant credentials (needed for real session creation;
session-dependent cases auto-skip when absent):

```bash
cd test-e2e
cp .env.example .env.local
# Edit .env.local: fill in sandbox API_KEY / APP_ID / MERCHANT_ID
```

> `.env.local` is in `.gitignore` and is never committed. The credentials are
> used only on the test backend server side and never reach the browser.
> `server/server.mjs` loads `.env.local` first.

---

## 2. Start dependencies

Real-device e2e needs two origins:

| Service | Default | Who starts it |
|---|---|---|
| hosted runtime (checkout repo) | `http://localhost:3000` | `npm run serve:dev` in the checkout repo (build with dev env vars, then `next start`). **Not** `npm run dev`. An agent starts and stops it itself, see below |
| test backend + harness page | `http://localhost:8090` | **Playwright starts it automatically** (`webServer`); or manually `pnpm --filter @sunbay/checkout-sdk-e2e run server` |

**Agent runbook for a real e2e run** (the agent does this itself; the usual "agent does not start
long-running processes" rule has this one exception):

1. Check: `curl -s -m 3 -o /dev/null -w '%{http_code}' http://localhost:3000/healthz`.
   - `200`: the runtime is already up. Reuse it and **do not stop it afterwards**.
   - Anything else: continue.
2. Start it from `checkout/` in the background, logging to a file and recording the PID
   (the build takes a few minutes): `nohup npm run serve:dev > /tmp/checkout-serve-dev.log 2>&1 &`.
   It is `build:dev` + `next start`, a production-shaped artifact. `npm run dev` is wrong here:
   Strict Mode double-mounts the runtime and the SDK handshake can time out.
3. Poll `/healthz` until `200` (give up and report with the log tail after ~10 minutes).
4. Build the SDK artifact and run the suite (section 3).
5. Stop it whether the suite passed or failed, and only if the agent started it: kill the
   process group, then confirm `:3000` is free (`lsof -iTCP:3000 -sTCP:LISTEN`).

Check the hosted runtime is up:

```bash
curl -s http://localhost:3000/healthz   # expect 200
```

> If hosted is down, session/mount cases fail (not skip). The error-path case
> C1-04 uses an unreachable port and does not depend on hosted.
> Port 8090 may be in use; to change it set `E2E_HARNESS_ORIGIN` and the backend
> `PORT` (see `.env.example`).

React harness (C11): Playwright `globalSetup` (`support/global-setup.ts`) bundles
`harness/react-app.tsx` into `harness/react.mjs` (git-ignored) with esbuild at the start of every
run, so a reused server never serves a stale bundle. A build failure fails the run. Build the
packages first (`pnpm run build`). Rebuild by hand with
`pnpm --filter @sunbay/checkout-sdk-e2e run build:react-harness` (`pnpm run server` does this too).

Optional stub (only for C1-03 PROTOCOL_UNSUPPORTED):

```bash
pnpm --filter @sunbay/checkout-sdk-e2e run stub   # http://localhost:8099
```

---

## 3. Run the tests

```bash
cd test-e2e

# All 46 cases
pnpm test

# By priority (tag filter)
pnpm test:p0            # P0 only (smoke / must-pass on release)
pnpm test:p1            # P1 only
pnpm exec playwright test --grep @p2
pnpm exec playwright test --grep @c4         # a single category (C1..C11)
pnpm exec playwright test --grep @c11        # React package cases (needs `pnpm run build` first)
pnpm exec playwright test --grep-invert @optional   # exclude the optional set (error paths / wallet invoke)

# A single case (by title keyword)
pnpm exec playwright test --grep "C2-02"

# A single file
pnpm exec playwright test tests/c4-theming.spec.ts

# Default: headless and full speed (no browser window, no slow-motion).
# Show the browser:
E2E_HEADED=1 pnpm test        # or: pnpm exec playwright test --headed
# Slow each action down (ms); combine with E2E_HEADED=1 to watch:
E2E_HEADED=1 E2E_SLOWMO=250 pnpm test
# Or set E2E_HEADED / E2E_SLOWMO in test-e2e/.env.local (commented out there by default;
# shell values win over the file).
```

Auto-skip logic:
- No sandbox credentials → all session-dependent cases **skip** (credential-free
  cases such as C1-02 still run).
- No stub runtime → C1-03 **skips**.
- No Apple/Google Pay capable environment → C6-05 **skips** (wallet unavailable
  is expected).

---

## 4. Read results

- **Terminal**: the `list` reporter prints each pass/skip/fail live.
- **HTML report**: `pnpm --filter @sunbay/checkout-sdk-e2e run report` (opens
  `playwright-report/`). Failures attach trace / screenshot / video.
- **Machine-readable JSON**: `playwright-report/results.json` (for an AI to parse
  per-case results and locate failures).

---

## 5. AI regression loop

This suite is designed as an AI-driven regression loop:

1. **Run**: `pnpm test` (or tiered `--grep @p0`), read `playwright-report/results.json`.
2. **Interpret**: locate pass/fail/skip by case id (C1-01…C7-10); for failures,
   read the trace/screenshot/assertion error.
3. **Attribute**:
   - Assertion failure → SDK/hosted behavior diverges from spec → map to the
     case's expected/assertions in `test-cases.md`.
   - Skip → an environment condition is unmet (credentials/stub/wallet), not a defect.
4. **Fix**: change the SDK (`js/src`) or hosted (`checkout` repo `src/sdk-runtime`),
   rebuild the artifact.
5. **Re-test**: re-run the case (`--grep "C4-03"`) → green → expand to the
   category → full regression.

**When adding an SDK feature**:
1. Add a structured case to `test-cases.md` (same template + markers).
2. Add a `test(... @pX @cN ...)` to the matching `tests/c*-*.spec.ts`, adding
   hooks/helpers in `harness.mjs` / `support/harness.ts` if needed.
3. Run the new case → green → fold into regression.

This closes the loop: feature → case → real-device test → AI finds defect → fix
→ re-test.

---

## 6. Directory layout

```
test-e2e/
├── README.md               Spec overview, three-layer architecture, markers
├── harness-design.md       Harness hook contract, assertion data sources, cross-origin rules
├── test-cases.md           46 structured cases (blueprint)
├── RUNNING.md              This file
├── package.json            @sunbay/checkout-sdk-e2e (workspace package, not published)
├── playwright.config.ts    Auto-starts the test backend, reporters, timeouts, headless default
├── tsconfig.json
├── .env.example            Credentials template (copy to .env.local)
├── server/
│   ├── server.mjs          Test backend: create-session + static serve harness/dist + /healthz
│   └── stub-runtime.mjs    Optional fake hello endpoint (PROTOCOL_UNSUPPORTED)
├── harness/
│   ├── harness.html        Harness page (slot containers + loads the SDK IIFE)
│   ├── harness.mjs         window.__sunbayHarness implementation
│   ├── react.html          React harness page (C11)
│   ├── react-app.tsx       React harness app, window.__sunbayReactHarness
│   └── build-react.mjs     esbuild bundle -> react.mjs (run by globalSetup)
├── fixtures/
│   └── test-cards.ts       Sandbox test cards
├── support/
│   ├── env.ts              Origin resolution + health probe + skip conditions
│   └── harness.ts          Playwright-side driver + PCI scan + card-entry helpers
└── tests/
    ├── c1-handshake.spec.ts            C1 (5)
    ├── c2-embedding.spec.ts            C2 (6)
    ├── c3-combination.spec.ts          C3 (9)
    ├── c4-theming.spec.ts              C4 (6)
    ├── c5-element-customization.spec.ts C5 (5)
    ├── c6-wallet-buttons.spec.ts       C6 (5)
    ├── c7-payment-lifecycle.spec.ts    C7 (10)
    └── c11-react.spec.ts               C11 (9)
```

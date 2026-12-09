#!/usr/bin/env bash
#
# scripts/post-release.sh — the commits that follow `pnpm release <version>`.
#
# What it does (commits only, it never pushes and never opens an MR):
#   1. Here: branch chore/release-<version> from the current branch and commit the three
#      package.json version bumps.
#   2. In the checkout-hosted repo: branch chore/bump-checkout-sdk-protocol-<version> from
#      origin/<its registered mainline>, bump @sunbay/checkout-sdk-protocol to ^<version> with
#      the official registry, run lint + tests, and commit package.json + package-lock.json.
#   3. In the same repo: add the published @sunbay/checkout-sdk-js <version> browser script to
#      sdk-js-versions.json (version + sha384 SRI taken from the npm tarball, so it is the exact
#      published bytes) and commit it. Hosted serves it at /assets/sdk-js/<version>/index.global.js.
#      Existing entries are never changed or removed. If step 2 was already done, step 3 uses its
#      own branch chore/host-sdk-js-<version>.
#
# Usage:
#   bash scripts/post-release.sh <version> [--refs <ID>]... [--skip-checks]
#   --refs ID      add a `Refs: ID` trailer to both commits (optional, repeatable; main task first)
#   --skip-checks  skip `npm run lint` and `npx vitest run` in checkout-hosted
#
# Then, from the workspace root, once per repository:
#   make mr REPO=checkout-sdk-web MERGE=1      # MERGE=1 only when you want it merged right away
#   make mr REPO=checkout-hosted MERGE=1
#
set -euo pipefail

REGISTRY="https://registry.npmjs.org"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKSPACE="$(cd "$ROOT/../../.." && pwd)"
CONSUMER="$WORKSPACE/frontend/web/checkout/checkout-hosted"

USAGE="usage: bash scripts/post-release.sh <version> [--refs <ID>]... [--skip-checks]"
VERSION="${1:-}"
[[ -n "$VERSION" ]] || { echo "$USAGE" >&2; exit 1; }
shift
REFS=()
SKIP_CHECKS=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --refs) [[ $# -ge 2 ]] || { echo "$USAGE" >&2; exit 1; }; REFS+=("$2"); shift 2 ;;
        --skip-checks) SKIP_CHECKS=true; shift ;;
        *) echo "$USAGE" >&2; exit 1 ;;
    esac
done
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "error: version must look like 0.5.0, got '$VERSION'" >&2
    exit 1
fi

trailers() {
    local out="" id
    if [[ ${#REFS[@]} -gt 0 ]]; then
        out=$'\n'
        for id in "${REFS[@]}"; do out+=$'\n'"Refs: $id"; done
    fi
    printf '%s' "$out"
}

# ---- 1. version bump commit in this repository ----
cd "$ROOT"
FILES=(protocol/package.json js/package.json react/package.json)
for f in "${FILES[@]}"; do
    actual="$(node -p "require('./$f').version")"
    [[ "$actual" == "$VERSION" ]] || { echo "error: $f is $actual, expected $VERSION (run pnpm release first)" >&2; exit 1; }
done
if [[ -z "$(git status --porcelain -- "${FILES[@]}")" ]]; then
    echo "==> $(basename "$ROOT"): version files already committed, skipping"
else
    if [[ -n "$(git status --porcelain --untracked-files=no | grep -v -E 'package\.json$' || true)" ]]; then
        echo "error: other tracked changes exist in $ROOT; commit or stash them first" >&2
        exit 1
    fi
    branch="chore/release-$VERSION"
    git switch -c "$branch"
    git add "${FILES[@]}"
    git commit -q -m "chore(release): release $VERSION" \
        -m "Publish protocol, js and react together at $VERSION (lockstep).$(trailers)"
    echo "==> $(basename "$ROOT"): committed on $branch ($(git log -1 --format=%h))"
fi

# ---- 2. consumer bump in checkout-hosted ----
[[ -d "$CONSUMER/.git" ]] || { echo "error: $CONSUMER is not cloned; clone it with make setup REPO=checkout-hosted" >&2; exit 1; }
mainline="$(cd "$WORKSPACE" && python3 meta/scripts/workspace.py mainline checkout-hosted)"
cd "$CONSUMER"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "error: tracked changes in $CONSUMER; commit or stash them first" >&2
    exit 1
fi
git fetch -q origin "$mainline"
SKIP_BUMP=false
if git show "origin/$mainline:package.json" | grep -q "\"@sunbay/checkout-sdk-protocol\": \"^$VERSION\""; then
    echo "==> checkout-hosted: origin/$mainline already depends on ^$VERSION, skipping the dependency bump"
    SKIP_BUMP=true
fi
if [[ "$SKIP_BUMP" == false ]]; then
    branch="chore/bump-checkout-sdk-protocol-$VERSION"
    git switch -c "$branch" "origin/$mainline"
    npm install "@sunbay/checkout-sdk-protocol@^$VERSION" --registry "$REGISTRY"
    if [[ "$SKIP_CHECKS" == false ]]; then
        npm run lint
        npx vitest run
    fi
    git add package.json package-lock.json
    git commit -q -m "chore(deps): bump @sunbay/checkout-sdk-protocol to ^$VERSION" \
        -m "Follow the $VERSION lockstep release of the checkout SDK packages.$(trailers)"
    echo "==> checkout-hosted: committed on $branch ($(git log -1 --format=%h)), based on origin/$mainline"
fi

# ---- 3. host the published browser script in checkout-hosted ----
if git show "origin/$mainline:sdk-js-versions.json" 2>/dev/null | grep -q "\"$VERSION\""; then
    echo "==> checkout-hosted: origin/$mainline already lists sdk-js $VERSION, skipping"
else
    if [[ "$SKIP_BUMP" == true ]]; then
        git switch -c "chore/host-sdk-js-$VERSION" "origin/$mainline"
    fi
    PACK_DIR="$(mktemp -d)"
    trap 'rm -rf "$PACK_DIR"' EXIT
    # The npm index can lag a few minutes after publishing; a failure here is safe to retry.
    (cd "$PACK_DIR" && npm pack "@sunbay/checkout-sdk-js@$VERSION" --registry "$REGISTRY" >/dev/null \
        && tar -xzf ./*.tgz package/dist/index.global.js) \
        || { echo "error: could not fetch @sunbay/checkout-sdk-js@$VERSION from $REGISTRY (index not propagated yet? retry in a few minutes)" >&2; exit 1; }
    INTEGRITY="sha384-$(openssl dgst -sha384 -binary "$PACK_DIR/package/dist/index.global.js" | openssl base64 -A)"
    VERSION="$VERSION" INTEGRITY="$INTEGRITY" node -e '
const fs = require("fs");
const f = "sdk-js-versions.json";
const data = JSON.parse(fs.readFileSync(f, "utf8"));
data.versions[process.env.VERSION] = { integrity: process.env.INTEGRITY };
fs.writeFileSync(f, JSON.stringify(data, null, 4) + "\n");
'
    # Check the entry end to end (downloads the tarball and verifies the hash).
    node scripts/fetch-sdk-js.js
    git add sdk-js-versions.json
    git commit -q -m "feat(sdk-js): host @sunbay/checkout-sdk-js $VERSION browser script" \
        -m "Serve the published script at /assets/sdk-js/$VERSION/index.global.js with SRI $INTEGRITY.$(trailers)"
    echo "==> checkout-hosted: committed sdk-js $VERSION ($(git log -1 --format=%h)), SRI $INTEGRITY"
fi

echo ""
echo "Done. Nothing was pushed. From $WORKSPACE:"
echo "  make mr REPO=checkout-sdk-web   [MERGE=1]"
echo "  make mr REPO=checkout-hosted    [MERGE=1]"

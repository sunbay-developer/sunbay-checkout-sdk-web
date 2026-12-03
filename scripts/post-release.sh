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
if git show "origin/$mainline:package.json" | grep -q "\"@sunbay/checkout-sdk-protocol\": \"^$VERSION\""; then
    echo "==> checkout-hosted: origin/$mainline already depends on ^$VERSION, skipping"
    echo ""
    echo "Done. Nothing was pushed."
    exit 0
fi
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

echo ""
echo "Done. Nothing was pushed. From $WORKSPACE:"
echo "  make mr REPO=checkout-sdk-web   [MERGE=1]"
echo "  make mr REPO=checkout-hosted    [MERGE=1]"

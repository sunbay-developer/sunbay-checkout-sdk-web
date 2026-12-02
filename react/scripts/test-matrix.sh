#!/usr/bin/env bash
# Runs the full react test suite against every supported React version.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSIONS=(16 17 18 19)
for v in "${VERSIONS[@]}"; do
    echo "=== React ${v} ==="
    if ! REACT_VERSION="${v}" pnpm exec vitest run; then
        echo "FAILED on React ${v}" >&2
        exit 1
    fi
done
echo "All React versions passed: ${VERSIONS[*]}"

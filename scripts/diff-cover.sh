#!/usr/bin/env bash
# =============================================================================
# diff-cover.sh  --  changed-line coverage gate (frontend SPA)
# =============================================================================
# Every line of logic we *change* must be exercised by a test. Unlike an
# absolute coverage % (which rewards gaming and punishes legacy untested code),
# diff-coverage only judges the lines in this diff -- the forward ratchet.
#
# Uses `diff-cover` (mature, language-agnostic). Reads Vitest's lcov output, so
# run `npm run test:coverage` first (CI does). Compares against the last released
# code by default (origin/crm3), with sensible fallbacks.
#
# Tunables (env):
#   TEST_SYNC_BASE        git ref/sha to diff against (default: auto-detect)
#   DIFF_COVER_FAIL_UNDER minimum % of changed lines covered (default: 90)
# =============================================================================
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

LCOV="coverage/lcov.info"
FAIL_UNDER="${DIFF_COVER_FAIL_UNDER:-90}"

if ! command -v diff-cover >/dev/null 2>&1; then
  echo "diff-cover not installed."
  echo "  install:  pipx install diff-cover   (or: pip3 install --user diff-cover)"
  exit 2
fi
if [ ! -f "$LCOV" ]; then
  echo "No $LCOV found. Run:  npm run test:coverage   (it must emit the lcov reporter)"
  exit 2
fi

# pick a base ref: explicit > merge-base with last release > with integration > prev commit
BASE="${TEST_SYNC_BASE:-}"
if [ -z "$BASE" ]; then
  BASE="$(git merge-base HEAD origin/crm3 2>/dev/null \
        || git merge-base HEAD origin/frontend 2>/dev/null \
        || git rev-parse HEAD~1 2>/dev/null \
        || echo HEAD)"
fi
echo "diff-cover: comparing against $BASE (fail-under ${FAIL_UNDER}%)"

diff-cover "$LCOV" --compare-branch "$BASE" --fail-under "$FAIL_UNDER"

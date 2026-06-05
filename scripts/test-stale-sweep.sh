#!/usr/bin/env bash
# =============================================================================
# test-stale-sweep.sh  --  anti-staleness sweep (frontend SPA)
# =============================================================================
# Catches the rot the in-session gate can't see across the WHOLE repo:
#   * ORPHAN  tests  -> a *.test.* whose subject file was deleted (FAIL)
#   * STRAY   .only  -> focused test left in committed code; skips the rest in CI (FAIL)
#   * SKIP    register -> every .skip/.todo, listed so they can't pile up silently (INFO)
#
# A test with no single subject (covers a feature, not one file) opts out of the
# orphan check with a comment anywhere in it:   // test-sync: no-subject
#
# Exit: 0 clean, 1 violations found.
# =============================================================================
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

FAIL=0
TESTS="$(find src -type f \( -name '*.test.ts' -o -name '*.test.tsx' \) 2>/dev/null | sort)"

echo "== Orphan tests (subject file deleted) =="
ORPH=0
while IFS= read -r t; do
  [ -z "$t" ] && continue
  grep -q 'test-sync: no-subject' "$t" 2>/dev/null && continue
  base="${t%.test.*}"
  if [ ! -f "${base}.ts" ] && [ ! -f "${base}.tsx" ]; then
    echo "  ORPHAN: $t  (no ${base}.ts[x] -- delete or repoint; add '// test-sync: no-subject' if intentional)"
    ORPH=$((ORPH+1)); FAIL=1
  fi
done <<< "$TESTS"
[ "$ORPH" -eq 0 ] && echo "  none"

echo
echo "== Stray .only (would skip the rest of the suite in CI) =="
ONLY="$(grep -rnE '\b(describe|it|test)\.only\(' src tests --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' 2>/dev/null || true)"
if [ -n "$ONLY" ]; then echo "$ONLY" | sed 's/^/  /'; FAIL=1; else echo "  none"; fi

echo
echo "== Skip register (review periodically; each needs a reason -- see TESTING.md) =="
SKIPS="$(grep -rnE '\b(describe|it|test)\.skip\(|\bxit\(|\bxdescribe\(|\b(it|test)\.todo\(' src tests --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' 2>/dev/null || true)"
if [ -n "$SKIPS" ]; then
  echo "$SKIPS" | sed 's/^/  /'
  echo "  ($(printf '%s\n' "$SKIPS" | wc -l | tr -d ' ') skip/todo markers -- legitimate env/viewport gates are fine; stale ones are not)"
else
  echo "  none"
fi

echo
if [ "$FAIL" -ne 0 ]; then
  echo "test-stale-sweep: FAIL (orphans and/or stray .only above)"; exit 1
fi
echo "test-stale-sweep: OK"

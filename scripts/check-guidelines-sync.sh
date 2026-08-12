#!/usr/bin/env bash
# =============================================================================
# check-guidelines-sync.sh -- shared charter blocks must not drift across repos
# =============================================================================
# Both repos keep full, readable standards docs. Some sections are SHARED and must
# stay byte-identical between the frontend and backend copies; only the stack-
# specific parts differ. Each shared region is delimited in BOTH files by a marker
# pair (a file may have more than one region; they are compared concatenated):
#       <!-- *-SYNC:BEGIN ... -->   ...   <!-- *-SYNC:END -->
#
# Checked file pairs (frontend copy vs backend copy):
#   * GUIDELINES.md  -- shared: Part A (principles) + Part B (security)
#   * TESTING.md     -- shared: Definition of Done + waiver policy
#
# CI in one repo can't see the other (that's why the rule SCRIPTS are duplicated),
# so this only ENFORCES where both repos sit side by side -- local dev, the
# frontend Stop hook, and the backend gate run from the dev box. When a sibling
# file is absent (isolated checkout) that pair is SKIPPED, not failed.
#
#   exit 0  -- every shared block identical (or its sibling absent -> skipped)
#   exit 1  -- a shared block differs, or a marker is missing (prints the diff)
#
# Usage:  check-guidelines-sync.sh
#   Locates ../frontend/<file> and ../backend/<file> relative to this script
#   (scripts/ lives one level under the repo root).
# =============================================================================
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
parent_dir="$(cd "$here/../.." 2>/dev/null && pwd || true)"   # scripts/ -> repo root -> parent dir

# Files whose shared (marked) block must match across the two repos.
PAIRS="GUIDELINES.md TESTING.md"

# Extract the lines strictly between every *-SYNC:BEGIN / *-SYNC:END pair.
extract() { awk '/SYNC:BEGIN/{f=1;next} /SYNC:END/{f=0} f' "$1"; }

rc=0
for f in $PAIRS; do
  fe="$parent_dir/frontend/$f"
  be="$parent_dir/backend/$f"

  if [ ! -f "$fe" ] || [ ! -f "$be" ]; then
    echo "guidelines-sync: SKIP $f -- a sibling copy is not present (need both repos side by side)."
    continue
  fi

  fe_block="$(extract "$fe")"
  be_block="$(extract "$be")"

  if [ -z "$fe_block" ] || [ -z "$be_block" ]; then
    echo "guidelines-sync: FAIL $f -- the *-SYNC:BEGIN/END markers are missing or empty in one copy:"
    echo "    frontend: $fe"
    echo "    backend:  $be"
    rc=1
    continue
  fi

  if [ "$fe_block" = "$be_block" ]; then
    echo "guidelines-sync: OK $f -- shared block identical across both repos."
  else
    echo "guidelines-sync: DRIFT $f -- the shared block differs between the repos."
    echo "    frontend: $fe"
    echo "    backend:  $be"
    echo "Make the SAME edit in both files so the marked block matches. Diff ( < frontend | > backend ):"
    diff <(printf '%s\n' "$fe_block") <(printf '%s\n' "$be_block") || true
    rc=1
  fi
done

exit "$rc"

#!/usr/bin/env bash
# =============================================================================
# test-sync-guard.sh  --  test-sync gate (frontend SPA + sibling Laravel repo)
# =============================================================================
# Layer 3 of the test-sync system: keeps tests in lockstep with code. It runs in
# two universes so it never false-alarms on unrelated work-in-progress:
#
#   hook  (default, "Stop" hook):  enforces ONLY on files Claude edited THIS
#         session (recorded by the PostToolUse hook in .claude/test-sync-touched,
#         cleared at SessionStart). This is "what we just finalised" -- it
#         ignores any pre-existing uncommitted WIP the user left in the tree.
#
#   check (--check, for CI / commit hooks / on demand):  enforces on a real diff
#         -- `git diff` vs TEST_SYNC_BASE if set (CI), else the working tree.
#
# Senior-QA design decisions:
#   * BLOCK-BY-DEFAULT, WAIVE-ON-THE-RECORD. A genuinely test-exempt change (pure
#     refactor, config, no-logic constant) is waived WITH A REASON in
#     .claude/test-sync-ack ("<TOKEN> -- <reason>"), never by killing the gate.
#   * FAIL-OPEN ON ERROR, FAIL-CLOSED ON DETECTION. Never wedge the session.
#   * NO INFINITE LOOPS. Honors `stop_hook_active`.
#   * RISK-TIERED. Invariant/crown-jewel modules get a louder callout.
#
# Tokens (a stable key per file across both repos):
#   frontend -> repo-relative path   e.g.  src/lib/plan-api.ts
#   backend  -> "backend:" + path    e.g.  backend:app/Services/Plan/Foo.php
# =============================================================================
set -uo pipefail

FRONTEND_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd || true)"
BACKEND_ROOT="$(cd "${FRONTEND_ROOT}/../backend" 2>/dev/null && pwd || true)"
ACK_FILE="${FRONTEND_ROOT}/.claude/test-sync-ack"
OFF_FILE="${FRONTEND_ROOT}/.claude/test-sync-off"
TOUCHED_FILE="${FRONTEND_ROOT}/.claude/test-sync-touched"

# --- mode / stdin ------------------------------------------------------------
MODE="hook"; STOP_ACTIVE="false"
BASE_REF="${TEST_SYNC_BASE:-}"
if [[ "${1:-}" == "--check" ]]; then
  MODE="check"; [ -n "${2:-}" ] && BASE_REF="$2"
elif [ ! -t 0 ]; then
  INPUT="$(cat 2>/dev/null || true)"
  if [ -n "${INPUT:-}" ] && command -v jq >/dev/null 2>&1; then
    STOP_ACTIVE="$(printf '%s' "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null || echo false)"
  fi
fi
[[ "$STOP_ACTIVE" == "true" ]] && exit 0           # anti-loop
[[ -f "$OFF_FILE" ]] && exit 0                       # emergency kill-switch (leaves a git trace)

# --- classification ----------------------------------------------------------
is_exempt() {  # source that legitimately needs no co-located unit test
  case "$1" in
    *.d.ts|src/main.tsx|src/vite-env.d.ts|src/styles/*|*.config.ts|*.config.js|*.config.mjs|.claude/*|scripts/*) return 0 ;;
    backend:database/migrations/*|backend:database/seeders/*|backend:database/factories/*) return 0 ;;
    backend:config/*|backend:routes/*|backend:bootstrap/*|backend:resources/views/*|backend:lang/*|backend:public/*) return 0 ;;
  esac; return 1
}
is_critical() {  # the invariant map -- louder message, same rule
  case "$1" in
    src/components/plans/*|src/components/bundles/*|src/components/discounts/*) return 0 ;;
    src/lib/plan-api.ts|src/lib/orders-api.ts|src/lib/permissions.ts) return 0 ;;
    backend:app/Services/Plan/*|backend:app/Models/Bundles.php|backend:app/Helpers/BundleHelper.php) return 0 ;;
    backend:app/Support/OperatingDays.php|*PlanDiscount*|*MovementService*|*PatientLifecycle*) return 0 ;;
  esac; return 1
}
is_test_token() {
  case "$1" in
    *.test.ts|*.test.tsx|tests/*) return 0 ;;                 # frontend
    backend:*Test.php) return 0 ;;                            # backend
  esac; return 1
}
is_source_token() {
  is_test_token "$1" && return 1
  is_exempt "$1" && return 1
  case "$1" in
    src/*.ts|src/*.tsx) return 0 ;;                           # frontend source
    backend:app/*.php) return 0 ;;                            # backend source
  esac; return 1
}

# --- waivers -----------------------------------------------------------------
# Local (in-session): .claude/test-sync-ack, "<TOKEN> -- reason" per line.
# CI (check mode): "Test-exempt: <TOKEN>" trailers in the commits under review
#   (the local ack file is gitignored, so it is absent on a fresh CI checkout).
ACK_TOKENS=""
[ -f "$ACK_FILE" ] && ACK_TOKENS="$(sed -e 's/[[:space:]]*--.*$//' -e 's/#.*$//' "$ACK_FILE" 2>/dev/null | awk 'NF' || true)"
if [ "$MODE" = "check" ] && [ -n "$BASE_REF" ]; then
  for _r in "$FRONTEND_ROOT" "$BACKEND_ROOT"; do
    [ -z "$_r" ] && continue
    _tr="$(git -C "$_r" log --format=%B "${BASE_REF}..HEAD" 2>/dev/null | sed -nE 's/^[Tt]est-exempt:[[:space:]]*([^[:space:]]+).*/\1/p' || true)"
    [ -n "$_tr" ] && ACK_TOKENS="${ACK_TOKENS}"$'\n'"${_tr}"
  done
fi
is_acked() { printf '%s\n' "$ACK_TOKENS" | grep -qxF "$1" 2>/dev/null; }

# --- build the universe of changed tokens ------------------------------------
# Sets (newline-delimited): SOURCE_TOKENS, TEST_TOKENS, DELETED_TOKENS
SOURCE_TOKENS=""; TEST_TOKENS=""; DELETED_TOKENS=""

abs_to_token() {  # absolute path -> token, or empty if outside both repos
  local p="$1"
  if [ -n "$FRONTEND_ROOT" ] && [[ "$p" == "$FRONTEND_ROOT/"* ]]; then printf '%s' "${p#$FRONTEND_ROOT/}";
  elif [ -n "$BACKEND_ROOT" ] && [[ "$p" == "$BACKEND_ROOT/"* ]]; then printf 'backend:%s' "${p#$BACKEND_ROOT/}"; fi
}

if [ "$MODE" = "hook" ]; then
  [ -s "$TOUCHED_FILE" ] || exit 0                  # nothing edited this session
  while IFS= read -r p; do
    [ -z "$p" ] && continue
    tok="$(abs_to_token "$p")"; [ -z "$tok" ] && continue
    if is_test_token "$tok"; then TEST_TOKENS+="${tok}"$'\n';
    elif is_source_token "$tok"; then SOURCE_TOKENS+="${tok}"$'\n'; fi
  done < <(sort -u "$TOUCHED_FILE" 2>/dev/null)
else
  collect() {  # repo_root  token_prefix
    local root="$1" pfx="$2"
    [ -z "$root" ] && return 0
    git -C "$root" rev-parse --git-dir >/dev/null 2>&1 || return 0
    local lines
    if [ -n "$BASE_REF" ]; then
      lines="$(git -C "$root" diff --name-status "$BASE_REF" 2>/dev/null || true)"
    else
      lines="$(git -C "$root" status --porcelain=v1 -uall 2>/dev/null | sed -E 's/^(..) /\1\t/' || true)"
    fi
    while IFS=$'\t' read -r st rest; do
      [ -z "${rest:-}" ] && continue
      local path="$rest"; case "$path" in *" -> "*) path="${path##* -> }" ;; esac
      path="${path%\"}"; path="${path#\"}"
      local tok="${pfx}${path}"
      case "$st" in
        *D*) DELETED_TOKENS+="${tok}"$'\n' ;;
        *)   if is_test_token "$tok"; then TEST_TOKENS+="${tok}"$'\n';
             elif is_source_token "$tok"; then SOURCE_TOKENS+="${tok}"$'\n'; fi ;;
      esac
    done <<< "$lines"
  }
  collect "$FRONTEND_ROOT" ""
  collect "$BACKEND_ROOT" "backend:"
fi

# --- matching ----------------------------------------------------------------
test_satisfied() {  # source token -> 0 if a matching test is in TEST_TOKENS
  local tok="$1"
  case "$tok" in
    backend:*)
      # Backend (Laravel) tests are named by BEHAVIOUR, not by class -- e.g.
      # PlanService.php is covered by CascadeDeleteGroupTest.php -- so a per-file
      # name match would false-block. Cheap, correct rule: a backend logic change
      # must ship WITH some test change. CI diff-coverage verifies per-LINE that
      # the changed code is actually exercised.
      printf '%s' "$TEST_TOKENS" | grep -q '^backend:' ;;
    *)
      # Frontend tests are co-located (foo.ts <-> foo.test.ts), so match by file.
      local dir base; dir="$(dirname "$tok")"; base="$(basename "$tok")"; base="${base%.*}"
      printf '%s\n' "$TEST_TOKENS" | grep -qxF "${dir}/${base}.test.ts" \
        || printf '%s\n' "$TEST_TOKENS" | grep -qxF "${dir}/${base}.test.tsx" ;;
  esac
}
expected_test() {
  case "$1" in
    backend:*) printf 'a tests/**/*Test.php (backend tests are named by behaviour; CI diff-coverage checks per-line)' ;;
    *) local d b; d="$(dirname "$1")"; b="$(basename "$1")"; b="${b%.*}"; printf '%s/%s.test.ts[x]' "$d" "$b" ;;
  esac
}

# --- evaluate ----------------------------------------------------------------
FINDINGS=""
while IFS= read -r tok; do
  [ -z "$tok" ] && continue
  crit=0; is_critical "$tok" && crit=1
  # No-waiver rule (TESTING.md sec.8): acks/Test-exempt trailers NEVER satisfy a
  # critical/invariant module -- only a real test does.
  [ "$crit" -eq 0 ] && is_acked "$tok" && continue
  test_satisfied "$tok" && continue
  FINDINGS+="MISSING"$'\t'"${tok}"$'\t'"$(expected_test "$tok")"$'\t'"${crit}"$'\n'
done < <(printf '%s' "$SOURCE_TOKENS" | awk 'NF' | sort -u)

# ORPHAN (check mode only -- relies on git knowing deletions)
if [ "$MODE" = "check" ]; then
  while IFS= read -r tok; do
    [ -z "$tok" ] && continue
    is_source_token "$tok" || continue
    case "$tok" in
      backend:*)
        cls="$(basename "${tok#backend:}" .php)"
        hit="$(git -C "$BACKEND_ROOT" ls-files "tests/**/${cls}Test.php" 2>/dev/null | head -1 || true)"
        [ -n "$hit" ] && printf '%s' "$DELETED_TOKENS" | grep -qxF "backend:${hit}" \
          || { [ -n "$hit" ] && FINDINGS+="ORPHAN"$'\t'"${tok}"$'\t'"backend:${hit}"$'\t'0$'\n'; } ;;
      *)
        d="$(dirname "$tok")"; b="$(basename "$tok")"; b="${b%.*}"
        for ext in ts tsx; do
          t="${d}/${b}.test.${ext}"
          [ -f "${FRONTEND_ROOT}/${t}" ] && ! printf '%s' "$DELETED_TOKENS" | grep -qxF "$t" \
            && FINDINGS+="ORPHAN"$'\t'"${tok}"$'\t'"${t}"$'\t'0$'\n'
        done ;;
    esac
  done < <(printf '%s' "$DELETED_TOKENS" | awk 'NF' | sort -u)
fi

# ONLY (focused test left behind -> would skip the rest of the suite in CI)
while IFS= read -r tok; do
  [ -z "$tok" ] && continue
  case "$tok" in backend:*) f="${BACKEND_ROOT}/${tok#backend:}" ;; *) f="${FRONTEND_ROOT}/${tok}" ;; esac
  [ -f "$f" ] && grep -qE '\b(describe|it|test)\.only\(' "$f" 2>/dev/null \
    && FINDINGS+="ONLY"$'\t'"${tok}"$'\t'-$'\t'1$'\n'
done < <(printf '%s' "$TEST_TOKENS" | awk 'NF' | sort -u)

# --- emit --------------------------------------------------------------------
if [ -z "$FINDINGS" ]; then
  [ "$MODE" = "check" ] && echo "test-sync: OK -- every changed source file has a matching changed test."
  exit 0
fi

report() {
  echo "TEST-SYNC GATE: changes are not yet matched by an updated test."; echo
  local crit="" norm="" orph="" only=""
  while IFS=$'\t' read -r kind tok exp c; do
    [ -z "$kind" ] && continue
    case "$kind" in
      MISSING) if [ "${c:-0}" = "1" ]; then crit+="  - ${tok}"$'\n'"      -> write/extend: ${exp}"$'\n';
               else norm+="  - ${tok}"$'\n'"      -> write/extend: ${exp}"$'\n'; fi ;;
      ORPHAN)  orph+="  - deleted ${tok}, but ${exp} still exists"$'\n' ;;
      ONLY)    only+="  - ${tok} has .only( -> remove it"$'\n' ;;
    esac
  done <<< "$FINDINGS"
  [ -n "$crit" ] && { echo "CRITICAL / invariant modules (MUST ship with a test -- waivers do NOT apply; see TESTING.md):"; printf '%s\n' "$crit"; }
  [ -n "$norm" ] && { echo "Changed source without an updated test:"; printf '%s\n' "$norm"; }
  [ -n "$orph" ] && { echo "Orphaned tests (delete or repoint -- tests die with their code):"; printf '%s\n' "$orph"; }
  [ -n "$only" ] && { echo "Focused tests left behind (skip the rest of the suite in CI):"; printf '%s\n' "$only"; }
  echo "Resolve by EITHER: (a) writing/updating the test (red first for bug fixes), OR"
  echo "(b) a logged waiver in .claude/test-sync-ack:  <TOKEN> -- <why no test is needed>"
  echo "    (critical/invariant modules accept (a) ONLY -- waivers are ignored for them)"
  echo "Full change->test map: TESTING.md"
}
REPORT="$(report)"

if [ "$MODE" = "check" ]; then printf '%s\n' "$REPORT"; exit 1; fi
if command -v jq >/dev/null 2>&1; then
  jq -cn --arg r "$REPORT" '{decision:"block", reason:$r}'
else
  esc="${REPORT//\\/\\\\}"; esc="${esc//\"/\\\"}"; esc="${esc//$'\n'/\\n}"
  printf '{"decision":"block","reason":"%s"}\n' "$esc"
fi
exit 0

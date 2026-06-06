#!/usr/bin/env bash
# =============================================================================
# guidelines-guard.sh  --  machine-checkable subset of GUIDELINES.md (Stop gate)
# =============================================================================
# Sibling to test-sync-guard.sh. Enforces ONLY the [M] machine-checkable rules
# from GUIDELINES.md -- the [B] behavioral ones (scope, simplicity, "is this the
# same thing") rely on Claude + review and cannot be grep-gated.
#
#   hook  (default, "Stop"):  scans ONLY files Claude edited THIS session
#         (.claude/test-sync-touched, the same tracker the test gate uses,
#         cleared at SessionStart) -- and ONLY their ADDED lines, so pre-existing
#         violations and unrelated WIP never block.
#   check (--check):  scans the working-tree diff in both repos (CI / on demand).
#
# Design (mirrors the test gate):
#   * BLOCK-BY-DEFAULT, WAIVE-ON-THE-RECORD. A false positive or a deliberate
#     exception is waived WITH A REASON in .claude/guidelines-ack:
#         <rule-id> -- reason            (waive that rule everywhere)
#         <token>::<rule-id> -- reason   (waive it in one file only)
#   * FAIL-OPEN ON ERROR, FAIL-CLOSED ON DETECTION. Never wedge the session.
#   * NO INFINITE LOOPS. Honors stop_hook_active.
#   * Kill-switch: .claude/guidelines-off (leaves a git trace).
# Tokens: frontend -> repo-relative path; backend -> "backend:" + path.
# =============================================================================
set -uo pipefail

FRONTEND_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd || true)"
BACKEND_ROOT="$(cd "${FRONTEND_ROOT}/../backend" 2>/dev/null && pwd || true)"
ACK_FILE="${FRONTEND_ROOT}/.claude/guidelines-ack"
OFF_FILE="${FRONTEND_ROOT}/.claude/guidelines-off"
TOUCHED_FILE="${GUIDELINES_TOUCHED:-${FRONTEND_ROOT}/.claude/test-sync-touched}"

# --- mode / stdin ------------------------------------------------------------
MODE="hook"; STOP_ACTIVE="false"; BASE_REF=""
if [[ "${1:-}" == "--check" ]]; then
  MODE="check"; BASE_REF="${2:-}"        # optional base ref -> CI diffs vs the merge-base
elif [ ! -t 0 ]; then
  INPUT="$(cat 2>/dev/null || true)"
  if [ -n "${INPUT:-}" ] && command -v jq >/dev/null 2>&1; then
    STOP_ACTIVE="$(printf '%s' "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null || echo false)"
  fi
fi
[[ "$STOP_ACTIVE" == "true" ]] && exit 0           # anti-loop
[[ -f "$OFF_FILE" ]] && exit 0                       # emergency kill-switch
DIFF_BASE="HEAD"; [ -n "$BASE_REF" ] && DIFF_BASE="$BASE_REF"   # added-lines compare point

# --- waivers -----------------------------------------------------------------
ACK_TOKENS=""
[ -f "$ACK_FILE" ] && ACK_TOKENS="$(sed -e 's/[[:space:]]*--.*$//' -e 's/#.*$//' "$ACK_FILE" 2>/dev/null | awk 'NF' || true)"
# CI (check mode): "Guidelines-exempt: <TOKEN>" trailers in the commits under review
#   (the local ack file is gitignored, so it is absent on a fresh CI checkout).
if [ "$MODE" = "check" ] && [ -n "$BASE_REF" ]; then
  for _r in "$FRONTEND_ROOT" "$BACKEND_ROOT"; do
    [ -z "$_r" ] && continue
    _tr="$(git -C "$_r" log --format=%B "${BASE_REF}..HEAD" 2>/dev/null | sed -nE 's/^[Gg]uidelines-exempt:[[:space:]]*([^[:space:]]+).*/\1/p' || true)"
    [ -n "$_tr" ] && ACK_TOKENS="${ACK_TOKENS}"$'\n'"${_tr}"
  done
fi
is_acked() { printf '%s\n' "$ACK_TOKENS" | grep -qxF "$1" 2>/dev/null; }

# --- token helpers -----------------------------------------------------------
abs_to_token() {
  local p="$1"
  if [ -n "$FRONTEND_ROOT" ] && [[ "$p" == "$FRONTEND_ROOT/"* ]]; then printf '%s' "${p#"$FRONTEND_ROOT"/}";
  elif [ -n "$BACKEND_ROOT" ] && [[ "$p" == "$BACKEND_ROOT/"* ]]; then printf 'backend:%s' "${p#"$BACKEND_ROOT"/}"; fi
}
tok_root() { case "$1" in backend:*) printf '%s' "$BACKEND_ROOT";; *) printf '%s' "$FRONTEND_ROOT";; esac; }
tok_rel()  { case "$1" in backend:*) printf '%s' "${1#backend:}";; *) printf '%s' "$1";; esac; }

# added (new) content lines: diff vs HEAD for tracked files, whole file if untracked
added_lines() {
  local root="$1" rel="$2"
  git -C "$root" rev-parse --git-dir >/dev/null 2>&1 || { cat "$root/$rel" 2>/dev/null; return; }
  if git -C "$root" ls-files --error-unmatch "$rel" >/dev/null 2>&1; then
    git -C "$root" diff -U0 "$DIFF_BASE" -- "$rel" 2>/dev/null | grep -E '^\+' | grep -vE '^\+\+\+' | sed 's/^+//'
  else
    cat "$root/$rel" 2>/dev/null
  fi
}

# --- findings ----------------------------------------------------------------
FINDINGS=""   # token \t rule-id \t message \t sample
add_finding() { # tok rule-id message sample
  local tok="$1" rid="$2" msg="$3" sample="$4"
  is_acked "$rid" && return 0
  is_acked "${tok}::${rid}" && return 0
  sample="$(printf '%s' "$sample" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | cut -c1-100)"
  FINDINGS+="${tok}"$'\t'"${rid}"$'\t'"${msg}"$'\t'"${sample}"$'\n'
}
# grep the current file's added lines (global LINES) for a pattern
LINES=""
flag() { # tok rule-id regex message
  # NOTE: -e is required so a pattern beginning with '-' (e.g. '->float(') is
  # treated as a pattern, not a CLI option (matters for grep AND ugrep).
  local hit; hit="$(printf '%s\n' "$LINES" | grep -nE -e "$3" 2>/dev/null | head -1 || true)"
  [ -n "$hit" ] && add_finding "$1" "$2" "$4" "${hit#*:}"
}

scan_token() {
  local tok="$1"
  case "$tok" in
    *.test.ts|*.test.tsx|tests/*|backend:*Test.php) return 0 ;;   # tests
    *.md|.claude/*|backend:*.md) return 0 ;;                      # docs / meta
  esac
  local root rel; root="$(tok_root "$tok")"; rel="$(tok_rel "$tok")"
  [ -z "$root" ] && return 0
  [ -f "$root/$rel" ] || return 0
  LINES="$(added_lines "$root" "$rel")"
  [ -z "$LINES" ] && return 0

  case "$tok" in
    src/*.ts|src/*.tsx)
      flag "$tok" "react-forwardref"   '\bforwardRef\b' \
        "React 19: pass ref as a normal prop; drop forwardRef (GUIDELINES A1/C1)."
      flag "$tok" "react-fc"           'React\.(FC|FunctionComponent)\b' \
        "Dated: don't type components with React.FC; type props directly (GUIDELINES A1/C1)."
      flag "$tok" "xss-innerhtml"      'dangerouslySetInnerHTML' \
        "XSS: sanitize server-supplied HTML before dangerouslySetInnerHTML (GUIDELINES Part B: web)."
      flag "$tok" "hardcoded-origin"   '(backend\.test|https?://(localhost|127\.0\.0\.1|api\.cutera\.pk))' \
        "Hardcoded origin: use a relative /api/ path + env, not an absolute URL (GUIDELINES C2)."
      flag "$tok" "localstorage-token" 'localStorage[^;]*([Tt]oken|[Aa]uth|[Jj]wt|[Bb]earer)' \
        "Don't store auth tokens in localStorage (GUIDELINES Part B: web)."
      # target=_blank without noopener (negative match -> handled inline)
      local hit
      hit="$(printf '%s\n' "$LINES" | grep -nE -e 'target=.{0,3}_blank' 2>/dev/null | grep -viE -e 'noopener' | head -1 || true)"
      [ -n "$hit" ] && add_finding "$tok" "blank-noopener" \
        "target=_blank needs rel=\"noopener noreferrer\" (GUIDELINES Part B: web)." "${hit#*:}"
      ;;
  esac
  case "$tok" in
    src/components/*|src/routes/*)
      flag "$tok" "component-fetch"    '\bfetch\(' \
        "Call src/lib/api.ts, not fetch() from a component/route (GUIDELINES C2)."
      ;;
  esac
  case "$tok" in
    backend:database/migrations/*.php)
      flag "$tok" "money-float"        '->[[:space:]]*(float|double)\(' \
        "Don't use float/double for money -- use ->decimal() (or integer minor units). If not money, waive (GUIDELINES C4)."
      flag "$tok" "migration-destructive" '->[[:space:]]*(dropColumn|renameColumn|dropForeign|dropUnique|dropIndex|dropPrimary|dropMorphs|dropConstrainedForeignId)\(|Schema::[[:space:]]*drop(IfExists)?\(' \
        "Non-additive migration (drop/rename) -- can break crm2's reads on the shared DB. Additive-only; run coexistence-check.sh; waive ONLY if confirmed crm2-safe (GUIDELINES C4)."
      ;;
    backend:app/Http/Requests/*.php|backend:app/Http/Controllers/*.php)
      flag "$tok" "bare-exists"        "['\"]exists:" \
        "Cross-tenant FK: use Rule::exists()->where('account_id', ...), not a bare exists: rule (GUIDELINES Part B: API)."
      flag "$tok" "raw-sql-interp"     'DB::raw\([^)]*\$' \
        "SQL-injection risk: parameterize; don't interpolate a variable into DB::raw (GUIDELINES Part B: DB)."
      ;;
  esac
}

# --- collect the universe ----------------------------------------------------
if [ "$MODE" = "hook" ]; then
  [ -s "$TOUCHED_FILE" ] || exit 0
  while IFS= read -r p; do
    [ -z "$p" ] && continue
    tok="$(abs_to_token "$p")"; [ -z "$tok" ] && continue
    scan_token "$tok"
  done < <(sort -u "$TOUCHED_FILE" 2>/dev/null)
else
  for pair in "${FRONTEND_ROOT}|" "${BACKEND_ROOT}|backend:"; do
    root="${pair%%|*}"; pfx="${pair#*|}"
    [ -z "$root" ] && continue
    git -C "$root" rev-parse --git-dir >/dev/null 2>&1 || continue
    if [ -n "$BASE_REF" ]; then
      _files="$(git -C "$root" diff --name-only "$BASE_REF" 2>/dev/null || true)"   # CI: changed since merge-base
    else
      _files="$(git -C "$root" status --porcelain=v1 -uall 2>/dev/null | sed -E 's/^...//; s/^.* -> //; s/^"//; s/"$//')"
    fi
    while IFS= read -r rel; do
      [ -z "$rel" ] && continue
      scan_token "${pfx}${rel}"
    done <<< "$_files"
  done
fi

# --- shared-charter drift ----------------------------------------------------
# Shared blocks of GUIDELINES.md (Part A+B) and TESTING.md (DoD + waiver) must stay
# byte-identical with the backend copies. Runs only where both repos sit side by
# side; the script self-skips otherwise.
SYNC_SCRIPT="${FRONTEND_ROOT}/scripts/check-guidelines-sync.sh"
if [ -f "$SYNC_SCRIPT" ]; then
  sync_out="$(bash "$SYNC_SCRIPT" 2>&1)"; sync_rc=$?
  if [ "$sync_rc" -ne 0 ]; then
    drifted="$(printf '%s\n' "$sync_out" | sed -nE 's/^guidelines-sync: (DRIFT|FAIL) ([^ ]+).*/\2/p' | paste -sd, - | sed 's/,/, /g')"
    first_diff="$(printf '%s\n' "$sync_out" | grep -E '^[<>]' | head -1 || true)"
    add_finding "charter" "charter-drift" \
      "Shared charter block drifted (${drifted:-GUIDELINES.md/TESTING.md}) -- make the SAME edit in both repos (run scripts/check-guidelines-sync.sh)." \
      "$first_diff"
  fi
fi

# --- emit --------------------------------------------------------------------
if [ -z "$FINDINGS" ]; then
  [ "$MODE" = "check" ] && echo "guidelines: OK -- no machine-checkable violations in changed code."
  exit 0
fi

report() {
  echo "GUIDELINES GATE: changed code trips machine-checkable rules in GUIDELINES.md."
  echo
  while IFS=$'\t' read -r tok rid msg sample; do
    [ -z "$tok" ] && continue
    echo "  - ${tok}  [${rid}]"
    echo "      ${msg}"
    [ -n "$sample" ] && echo "      > ${sample}"
  done <<< "$(printf '%s' "$FINDINGS" | sort -u)"
  echo
  echo "Fix the code, OR log a waiver in .claude/guidelines-ack:"
  echo "    <rule-id> -- <why>            (waive that rule everywhere)"
  echo "    <token>::<rule-id> -- <why>   (waive it in one file only)"
  echo "Only [M] machine-checkable rules are gated here; [B] behavioral rules rely on you. Charter: GUIDELINES.md"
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

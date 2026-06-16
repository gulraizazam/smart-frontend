#!/usr/bin/env bash
#
# deploy-crm3.sh - the SANCTIONED, gated way to put the SPA on crm3.cutera.pk.
# ---------------------------------------------------------------------------
# NOTE on the name: this deploys to the crm3.cutera.pk DOMAIN. The git release
# branch is `frontend` (not `crm3` - that branch was retired; the flow is now
# shahid -> frontend -> deploy, mirroring the backend's `backend` branch).
#
# It is FAIL-CLOSED: every gate must pass or it refuses, so prod can only ever
# run code that (a) is exactly what's on origin/frontend, (b) passed the unit
# suite + production build, and (c) is >= what's already live (local ahead of
# prod). This replaces the ad-hoc "npm run build + scp" that let a half-followed
# process reach prod (the gap that bit us; see project_deploy_pipelines).
#
# Deploy mechanics are unchanged from the documented manual flow: build, tar
# dist/ EXCLUDING .htaccess, scp, atomic spa.new -> swap PRESERVING the server's
# hand-maintained .htaccess (SPA rewrite + Basic-Auth gate + security headers).
#
# Usage:
#   bash scripts/deploy-crm3.sh --check   # run ALL gates, do NOT deploy
#   bash scripts/deploy-crm3.sh           # gates, then deploy (asks before the write)
#
# Optional (enables the "local >= live, no regression" gate; warns if unset):
#   export CRM3_GATE_AUTH='user:pass'     # the crm3 under-construction Basic-Auth creds
#
# Overridable (defaults = known prod target):
#   SSH_KEY SSH_PORT SSH_HOST CRM3_SPA_DIR CRM3_URL API_URL CRM2_URL DEPLOY_BRANCH
#
set -euo pipefail

FRONTEND="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$FRONTEND"

DEPLOY_BRANCH="${DEPLOY_BRANCH:-frontend}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/cuteraesthetics_hostinger}"
SSH_PORT="${SSH_PORT:-65002}"
SSH_HOST="${SSH_HOST:-u572390775@156.67.66.146}"
CRM3_SPA_DIR="${CRM3_SPA_DIR:-/home/u572390775/domains/crm3.cutera.pk/spa}"
CRM3_URL="${CRM3_URL:-https://crm3.cutera.pk}"
API_URL="${API_URL:-https://api.cutera.pk}"
CRM2_URL="${CRM2_URL:-https://crm2.cutera.pk}"

CHECK_ONLY=0; [ "${1:-}" = "--check" ] && CHECK_ONLY=1

say()  { printf '\n>> %s\n' "$*"; }
warn() { printf '   WARN: %s\n' "$*" >&2; }
die()  { printf '\nREFUSING: %s\n' "$*" >&2; exit 1; }

ssh_prod() { ssh -i "$SSH_KEY" -p "$SSH_PORT" "$SSH_HOST" "$@"; }
scp_prod() { scp -i "$SSH_KEY" -P "$SSH_PORT" "$@"; }
http()     { curl -skS -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }
# crm2 is intentionally Basic-Auth locked for maintenance (same creds as the crm3
# gate); 200 (authed) or 401 (gate up) both mean crm2 is alive. Authenticate when
# the gate creds are present for the stronger 200 check.
crm2_code() {
  local auth="${CRM2_GATE_AUTH:-${CRM3_GATE_AUTH:-}}"
  if [ -n "$auth" ]; then
    curl -skS -u "$auth" -o /dev/null -w '%{http_code}' "$CRM2_URL/login" 2>/dev/null || echo 000
  else
    http "$CRM2_URL/login"
  fi
}
live_commit() { curl -skS -u "$CRM3_GATE_AUTH" "$CRM3_URL/version.json" 2>/dev/null \
                 | sed -n 's/.*"commit"[^"]*"\([^"]*\)".*/\1/p'; }

# ---- Gate 1: on the release branch, working tree clean ----------------------
say "Gate 1/5: on '$DEPLOY_BRANCH' with a clean tree"
branch="$(git rev-parse --abbrev-ref HEAD)"
[ "$branch" = "$DEPLOY_BRANCH" ] \
  || die "on '$branch', not '$DEPLOY_BRANCH'. Deploy only from the release branch (merge shahid -> frontend first)."
git diff --quiet && git diff --cached --quiet \
  || die "working tree has uncommitted changes - commit or stash first."
HEAD_SHA="$(git rev-parse HEAD)"
HEAD_SHORT="$(git rev-parse --short HEAD)"
echo "   HEAD = $HEAD_SHORT"

# ---- Gate 2: local == origin/frontend (no laptop-only code, not stale) ------
say "Gate 2/5: local '$DEPLOY_BRANCH' is in sync with origin/$DEPLOY_BRANCH"
git fetch origin "$DEPLOY_BRANCH" --quiet
ORIGIN_SHA="$(git rev-parse "origin/$DEPLOY_BRANCH")"
[ "$HEAD_SHA" = "$ORIGIN_SHA" ] \
  || die "local $DEPLOY_BRANCH ($HEAD_SHORT) != origin/$DEPLOY_BRANCH ($(git rev-parse --short "origin/$DEPLOY_BRANCH")).
         Push or pull so you deploy EXACTLY what's on origin - prod must never run laptop-only code."

# ---- Gate 3: prod reachable + local >= live (no regression) -----------------
say "Gate 3/5: prod reachability + local >= live"
c2="$(crm2_code)"
case "$c2" in
  200|401) echo "   crm2 $CRM2_URL/login -> $c2 (up; 401 = Basic-Auth maintenance lock)" ;;
  *) die "$CRM2_URL/login -> $c2 (want 200/401). Won't deploy while crm2 (shared box) looks down." ;;
esac
api="$(http "$API_URL/api/user")"
[ "$api" = 401 ] || warn "$API_URL/api/user -> $api (expected 401) - check the API the SPA targets."
echo "   api  $API_URL/api/user -> $api"
if [ -n "${CRM3_GATE_AUTH:-}" ]; then
  live="$(live_commit)"
  if [ -n "$live" ] && [ "$live" != "dev" ]; then
    if git rev-parse --verify --quiet "${live}^{commit}" >/dev/null 2>&1; then
      git merge-base --is-ancestor "$live" "$HEAD_SHA" \
        || die "live crm3 commit ($live) is NOT an ancestor of local HEAD ($HEAD_SHORT) - prod is AHEAD of local.
               Violates local-ahead-of-prod. Pull / investigate before deploying."
      echo "   live=$live is at/behind HEAD -> ok"
    else
      warn "live commit $live not in local history - can't prove local>=prod (prod built from a branch you lack?)."
    fi
  else
    warn "live version.json missing or 'dev' - first stamped deploy, or an unstamped build is live."
  fi
else
  warn "CRM3_GATE_AUTH unset - skipping the live>=local regression gate (set it to enforce)."
fi

# ---- Gate 4: unit suite -----------------------------------------------------
say "Gate 4/5: npm test"
npm test

# ---- Gate 5: production build (stamped) + sanity ----------------------------
say "Gate 5/5: npm run build (typecheck + build), stamped VITE_COMMIT=$HEAD_SHORT"
VITE_COMMIT="$HEAD_SHORT" npm run build
printf '{"commit":"%s","branch":"%s","builtAt":"%s"}\n' \
  "$HEAD_SHORT" "$DEPLOY_BRANCH" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > dist/version.json
[ -f dist/index.html ] || die "build produced no dist/index.html"
grep -rq "https://api.cutera.pk" dist/assets/ \
  || die "dist bundle does not reference https://api.cutera.pk - .env.production not applied to the build."
echo "   dist/ ok: index.html + version.json present, API base baked in"

# ---- Stop here in --check mode ----------------------------------------------
if [ "$CHECK_ONLY" = 1 ]; then
  say "ALL GATES PASSED (--check). Not deploying."
  exit 0
fi

# ---- Deploy: atomic swap, PRESERVE the server .htaccess ---------------------
if [ "${DEPLOY_YES:-}" = 1 ]; then
  say "All gates passed. DEPLOY_YES=1 -> deploying $HEAD_SHORT non-interactively."
else
  printf '\nAll gates passed. Deploy %s to %s:%s ? [y/N] ' "$HEAD_SHORT" "$SSH_HOST" "$CRM3_SPA_DIR"
  # Read from the TTY, not stdin, for consistency with deploy-api.sh.
  read -r ans </dev/tty 2>/dev/null || ans=""
  [ "$ans" = y ] || [ "$ans" = Y ] || die "aborted by operator."
fi

say "Packaging dist/ (excluding .htaccess) and uploading"
COPYFILE_DISABLE=1 tar czf /tmp/crm3-dist.tgz --exclude='./.htaccess' -C dist .
scp_prod /tmp/crm3-dist.tgz "$SSH_HOST:/tmp/crm3-dist.tgz"

TS="$(date -u +%Y%m%d-%H%M%S)"
parent="$(dirname "$CRM3_SPA_DIR")"
base="$(basename "$CRM3_SPA_DIR")"
say "Swapping on the server (keeps the server's .htaccess: gate + SPA rewrite + headers)"
ssh_prod "set -e; cd '$parent'; \
  rm -rf spa.new && mkdir spa.new && tar xzf /tmp/crm3-dist.tgz -C spa.new && \
  cp -p '$base/.htaccess' spa.new/.htaccess && \
  mv '$base' 'spa.bak-$TS' && mv spa.new '$base' && \
  ls -1dt spa.bak-* 2>/dev/null | tail -n +4 | xargs -r rm -rf && \
  rm -f /tmp/crm3-dist.tgz && \
  echo 'swapped; rollback: cd $parent && rm -rf $base && mv spa.bak-$TS $base'"
rm -f /tmp/crm3-dist.tgz

# ---- Post-deploy verification ----------------------------------------------
say "Verify"
gate="$(http "$CRM3_URL/")"
# crm3 is public/live now (the old Basic-Auth "under construction" gate is gone),
# so 200 is expected; a 401 just means a gate is back. Either is "up" — only an
# unreachable site (000/5xx) signals the .htaccess (SPA rewrite) may be lost.
echo "   $CRM3_URL/ -> $gate (200 public / 401 gated = SPA serving)"
case "$gate" in 200|401) ;; *) warn "crm3 / -> $gate - the server .htaccess (SPA rewrite) may be lost. Check immediately." ;; esac
if [ -n "${CRM3_GATE_AUTH:-}" ]; then
  now="$(live_commit)"
  [ "$now" = "$HEAD_SHORT" ] && echo "   live version.json commit = $now (matches deploy)" \
                             || warn "live version.json=$now != deployed $HEAD_SHORT"
fi
c2="$(crm2_code)"
echo "   $CRM2_URL/login -> $c2 (200 authed / 401 maintenance lock = crm2 OK)"
case "$c2" in 200|401) ;; *) warn "crm2 $c2 after deploy - investigate." ;; esac

say "DONE. Deployed $HEAD_SHORT to crm3. Rollback note printed above (spa.bak-$TS)."

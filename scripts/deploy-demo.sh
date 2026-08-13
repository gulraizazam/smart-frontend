#!/usr/bin/env bash
#
# deploy-demo.sh — the SANCTIONED, gated way to put the SPA on demo.smartaesthetics.pk.
# ---------------------------------------------------------------------------
# The demo stack is fully isolated from prod:
#   demo.smartaesthetics.pk  (SPA, this script deploys it)
#   apidemo.smartaesthetics.pk  (Laravel backend, deployed separately)
#   u941750079_demo_db  (MySQL, cloned from prod once — drifts independently)
#
# It is FAIL-CLOSED: on the wrong branch, dirty tree, out-of-sync with origin,
# missing build output → refuses. Same shape as scripts/deploy-frontend.sh,
# targets the demo host.
#
# Usage:
#   bash scripts/deploy-demo.sh --check   # run all gates + build, do NOT upload
#   bash scripts/deploy-demo.sh           # gates + build, then upload (asks before write)
#
# Env overrides (defaults = the known demo target):
#   SSH_HOST SSH_PORT SSH_KEY DEMO_SPA_DIR DEMO_URL DEPLOY_BRANCH
#
# Auth: uses your ssh client's usual auth chain (ssh-agent, ~/.ssh/config, SSH_KEY).
# On Windows Git Bash without an SSH key, expect to type the password 2× (upload + swap).
# Recommended one-time setup: put your pubkey in the demo host's ~/.ssh/authorized_keys.
#
set -euo pipefail

FRONTEND="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$FRONTEND"

DEPLOY_BRANCH="${DEPLOY_BRANCH:-demo}"
SSH_KEY="${SSH_KEY:-}"
SSH_PORT="${SSH_PORT:-65002}"
SSH_HOST="${SSH_HOST:-u941750079@45.13.255.150}"
DEMO_SPA_DIR="${DEMO_SPA_DIR:-domains/smartaesthetics.pk/public_html/demo}"
DEMO_URL="${DEMO_URL:-https://demo.smartaesthetics.pk}"

CHECK_ONLY=0; [ "${1:-}" = "--check" ] && CHECK_ONLY=1

say()  { printf '\n>> %s\n' "$*"; }
warn() { printf '   WARN: %s\n' "$*" >&2; }
die()  { printf '\nREFUSING: %s\n' "$*" >&2; exit 1; }

SSH_ARGS=(-p "$SSH_PORT")
SCP_ARGS=(-P "$SSH_PORT")
if [ -n "$SSH_KEY" ]; then
  SSH_ARGS+=(-i "$SSH_KEY")
  SCP_ARGS+=(-i "$SSH_KEY")
fi
ssh_demo() { ssh "${SSH_ARGS[@]}" "$SSH_HOST" "$@"; }
scp_demo() { scp "${SCP_ARGS[@]}" "$@"; }
http()     { curl -sSk -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }

# ---- Gate 1: on the demo branch, working tree clean ------------------------
say "Gate 1/4: on '$DEPLOY_BRANCH' with a clean tree"
branch="$(git rev-parse --abbrev-ref HEAD)"
[ "$branch" = "$DEPLOY_BRANCH" ] \
  || die "on '$branch', not '$DEPLOY_BRANCH'. Check out '$DEPLOY_BRANCH' first."
git diff --quiet && git diff --cached --quiet \
  || die "working tree has uncommitted changes — commit or stash first."
HEAD_SHA="$(git rev-parse HEAD)"
HEAD_SHORT="$(git rev-parse --short HEAD)"
echo "   HEAD = $HEAD_SHORT"

# ---- Gate 2: local == origin/demo (unless first deploy) --------------------
say "Gate 2/4: local '$DEPLOY_BRANCH' in sync with origin/$DEPLOY_BRANCH"
if git ls-remote --exit-code --heads origin "$DEPLOY_BRANCH" >/dev/null 2>&1; then
  git fetch origin "$DEPLOY_BRANCH" --quiet
  ORIGIN_SHA="$(git rev-parse "origin/$DEPLOY_BRANCH")"
  [ "$HEAD_SHA" = "$ORIGIN_SHA" ] \
    || die "local $DEPLOY_BRANCH ($HEAD_SHORT) != origin/$DEPLOY_BRANCH ($(git rev-parse --short origin/$DEPLOY_BRANCH)).
           Push or pull so you deploy EXACTLY what's on origin/$DEPLOY_BRANCH."
else
  warn "origin/$DEPLOY_BRANCH doesn't exist yet (first deploy). Push it after this deploy proves out."
fi

# ---- Gate 3: build (fresh dist/ from --mode demo) --------------------------
say "Gate 3/4: npm run build:demo"
rm -rf dist
npm run build:demo
[ -f dist/index.html ] || die "build produced no dist/index.html"
[ -f dist/.htaccess ]  || die "build produced no dist/.htaccess"

# Sanity: baked API URL is the demo one, not prod's.
if grep -qE 'portal\.alluraesthetics\.pk' dist/assets/index-*.js 2>/dev/null; then
  die "built SPA still references portal.alluraesthetics.pk — check .env.demo VITE_API_BASE_URL"
fi

# Stamp version.json so /version.json on the live site tells us what's there.
cat > dist/version.json <<EOF
{
  "commit": "$HEAD_SHA",
  "short":  "$HEAD_SHORT",
  "branch": "$DEPLOY_BRANCH",
  "target": "demo.smartaesthetics.pk",
  "api":    "https://apidemo.smartaesthetics.pk",
  "built_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF

# ---- Gate 4: prod-adjacent reachability (best-effort) ----------------------
say "Gate 4/4: demo API reachable"
api_code=$(http "https://apidemo.smartaesthetics.pk/api/user")
[ "$api_code" = "302" ] || [ "$api_code" = "401" ] \
  || warn "apidemo /api/user -> $api_code (expected 302 or 401)"
echo "   apidemo /api/user -> $api_code"

if [ "$CHECK_ONLY" -eq 1 ]; then
  say "--check mode: gates + build passed, no upload performed."
  exit 0
fi

# ---- confirm before writing to prod-adjacent server ------------------------
printf '\nReady to deploy %s -> %s (%s@%s:%s). Continue? [y/N] ' \
  "$HEAD_SHORT" "$DEMO_URL" "$SSH_HOST" "$SSH_PORT" "$DEMO_SPA_DIR"
read -r ans
case "$ans" in y|Y|yes|YES) ;; *) die "aborted." ;; esac

# ---- tar + upload + atomic-ish swap on server ------------------------------
TARBALL="$(mktemp -t demo-dist-XXXXXX.tar.gz)"
trap 'rm -f "$TARBALL"' EXIT

say "packaging dist/ -> $TARBALL"
tar -czf "$TARBALL" -C dist .

REMOTE_DIR="$(dirname "$DEMO_SPA_DIR")"
REMOTE_LEAF="$(basename "$DEMO_SPA_DIR")"
REMOTE_TAR="$REMOTE_DIR/demo-dist.tar.gz"

say "uploading tarball to $SSH_HOST:$REMOTE_TAR"
scp_demo "$TARBALL" "$SSH_HOST:$REMOTE_TAR"

TS=$(date -u +%Y%m%d-%H%M%S)
say "server-side swap: $REMOTE_LEAF -> $REMOTE_LEAF.prev-$TS ; new build -> $REMOTE_LEAF"
ssh_demo bash -s <<EOF
set -eu
cd "\$HOME/$REMOTE_DIR"
rm -rf $REMOTE_LEAF.new
mkdir $REMOTE_LEAF.new
tar -xzf demo-dist.tar.gz -C $REMOTE_LEAF.new
mv $REMOTE_LEAF $REMOTE_LEAF.prev-$TS
mv $REMOTE_LEAF.new $REMOTE_LEAF
rm -f demo-dist.tar.gz
# Prune backups: keep newest 3.
ls -1dt $REMOTE_LEAF.prev-* 2>/dev/null | tail -n +4 | xargs -r rm -rf
EOF

# ---- verify ---------------------------------------------------------------
say "verifying live"
live_code=$(http "$DEMO_URL/")
echo "   $DEMO_URL/ -> $live_code"
[ "$live_code" = "200" ] || warn "expected 200, got $live_code"
LIVE_SHORT=$(curl -sSk "$DEMO_URL/version.json?t=$(date +%s)" \
  | sed -n 's/.*"short"[^"]*"\([^"]*\)".*/\1/p')
[ "$LIVE_SHORT" = "$HEAD_SHORT" ] \
  || warn "live commit $LIVE_SHORT != local $HEAD_SHORT — CDN cache or swap failed?"
echo "   live commit = $LIVE_SHORT"

say "DONE — deployed $HEAD_SHORT to $DEMO_URL"

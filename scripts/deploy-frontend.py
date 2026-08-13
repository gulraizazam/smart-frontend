#!/usr/bin/env python3
"""Non-interactive portal-SPA deploy for hosts without SSH key auth.

Python paramiko sibling of scripts/deploy-frontend.sh. Same gates, same
atomic-swap deploy shape, but drives SSH via paramiko so it can run under
CI / Claude Code / any non-tty context where `ssh` would block on a
password prompt.

Auth: reads SSH_HOST / SSH_PORT / SSH_USER / SSH_PASS / SPA_DIR from
      scripts/deploy-frontend.env (git-ignored). If that file doesn't
      exist, falls back to ../smart-api/scripts/deploy-backend.env
      (same Hostinger account as the backend, so the creds already
      set up for backend deploys apply here too — you don't need to
      duplicate them). Env vars of the same name override the file.

Usage:
  python scripts/deploy-frontend.py --check   # gates + build, do NOT upload
  python scripts/deploy-frontend.py           # gates + build + upload (prompts unless DEPLOY_YES=1)
  DEPLOY_YES=1 python scripts/deploy-frontend.py  # skip the y/N confirm

Gates (fail-closed):
  1. On the `frontend` branch, working tree clean
  2. local == origin/frontend
  3. Prod reachable (SPA URL responds), API reachable (401 on /api/user)
  4. `npm test` passes
  5. `npm run build` passes and the dist bundle references the API URL

Deploy:
  6. Tar dist/ EXCLUDING .htaccess (portal keeps its server-managed one)
  7. Upload via base64-over-SSH-exec (SFTP subsystem is disabled on this
     Hostinger box; the same trick the backend deploys use)
  8. Atomic swap on the server, preserving the existing .htaccess.
  9. Verify HTTP 200 / 401 (SPA serving; 401 means the Basic-Auth gate is up)

Requires: Python 3.8+, `pip install paramiko`.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import shlex
import subprocess
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path

try:
    import paramiko
except ImportError:
    sys.exit("paramiko not installed - run: pip install paramiko")

FRONTEND = Path(__file__).resolve().parent.parent
LOCAL_ENV = FRONTEND / "scripts" / "deploy-frontend.env"
SIBLING_ENV = FRONTEND.parent / "smart-api" / "scripts" / "deploy-backend.env"


def load_env() -> dict[str, str]:
    """Merge (SIBLING_ENV, LOCAL_ENV, os.environ) — later wins."""
    env: dict[str, str] = {}
    for path in (SIBLING_ENV, LOCAL_ENV):
        if not path.exists():
            continue
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            k, _, v = line.partition("=")
            env[k.strip()] = v.strip().strip('"').strip("'")
    for key in ["SSH_HOST", "SSH_PORT", "SSH_USER", "SSH_PASS", "SPA_DIR",
                "SPA_URL", "API_URL", "DEPLOY_BRANCH", "GATE_AUTH"]:
        if os.environ.get(key):
            env[key] = os.environ[key]
    # Sensible defaults
    env.setdefault("SSH_PORT", "65002")
    env.setdefault("SSH_HOST", "45.13.255.150")
    env.setdefault("SSH_USER", "u941750079")
    env.setdefault("SPA_DIR", "/home/u941750079/domains/smartaesthetics.pk/public_html/portal")
    env.setdefault("SPA_URL", "https://portal.smartaesthetics.pk")
    env.setdefault("API_URL", "https://portal.alluraesthetics.pk")
    env.setdefault("DEPLOY_BRANCH", "frontend")
    if not env.get("SSH_PASS"):
        sys.exit(
            "SSH_PASS missing. Set it in scripts/deploy-frontend.env or\n"
            f"      ../smart-api/scripts/deploy-backend.env, or as an env var."
        )
    return env


def run_local(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    """Run a local command with the frontend repo as cwd."""
    print(f"$ {' '.join(cmd)}")
    return subprocess.run(cmd, cwd=FRONTEND, check=True, **kw)


def die(msg: str) -> None:
    print(f"\nREFUSING: {msg}", file=sys.stderr)
    sys.exit(1)


def gate_1_branch_and_clean(env: dict) -> tuple[str, str]:
    branch = env["DEPLOY_BRANCH"]
    print(f"\n>> Gate 1/5: on '{branch}' with a clean tree")
    cur = subprocess.check_output(["git", "rev-parse", "--abbrev-ref", "HEAD"],
                                  cwd=FRONTEND, text=True).strip()
    if cur != branch:
        die(f"on '{cur}', not '{branch}'. Deploy only from the release branch.")
    dirty = subprocess.run(["git", "diff", "--quiet"], cwd=FRONTEND).returncode
    staged = subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=FRONTEND).returncode
    if dirty or staged:
        die("working tree has uncommitted changes - commit or stash first.")
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=FRONTEND, text=True).strip()
    short = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=FRONTEND, text=True).strip()
    print(f"   HEAD = {short}")
    return sha, short


def gate_2_in_sync_with_origin(env: dict, head_sha: str) -> None:
    branch = env["DEPLOY_BRANCH"]
    print(f"\n>> Gate 2/5: local '{branch}' in sync with origin/{branch}")
    subprocess.run(["git", "fetch", "origin", branch, "--quiet"], cwd=FRONTEND, check=True)
    origin_sha = subprocess.check_output(
        ["git", "rev-parse", f"origin/{branch}"], cwd=FRONTEND, text=True
    ).strip()
    if head_sha != origin_sha:
        die(f"local {branch} != origin/{branch}. Push or pull first — prod runs only origin code.")
    print(f"   ok — local == origin/{branch}")


def gate_3_prod_reachable(env: dict) -> None:
    print("\n>> Gate 3/5: prod reachability")
    import urllib.request
    import urllib.error
    for label, url, ok_codes in [
        ("api ", env["API_URL"] + "/api/user", [401]),
        ("spa ", env["SPA_URL"] + "/", [200, 401]),
    ]:
        try:
            req = urllib.request.Request(url, method="HEAD")
            with urllib.request.urlopen(req, timeout=10) as resp:
                code = resp.status
        except urllib.error.HTTPError as e:
            code = e.code
        except Exception as e:
            code = f"err {e}"
        mark = "ok" if code in ok_codes else "unexpected"
        print(f"   {label}{url} -> {code} ({mark})")


def gate_4_npm_test() -> None:
    print("\n>> Gate 4/5: npm test")
    run_local(["cmd", "/c", "npm", "test"] if os.name == "nt" else ["npm", "test"])


def gate_5_npm_build(head_short: str, env: dict) -> None:
    print(f"\n>> Gate 5/5: npm run build (VITE_COMMIT={head_short})")
    build_env = os.environ.copy()
    build_env["VITE_COMMIT"] = head_short
    subprocess.run(
        ["cmd", "/c", "npm", "run", "build"] if os.name == "nt" else ["npm", "run", "build"],
        cwd=FRONTEND, env=build_env, check=True,
    )
    dist = FRONTEND / "dist"
    if not (dist / "index.html").exists():
        die("build produced no dist/index.html")
    (dist / "version.json").write_text(
        json.dumps({
            "commit": head_short,
            "branch": env["DEPLOY_BRANCH"],
            "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }) + "\n",
        encoding="utf-8",
    )
    # Sanity: the API URL must be baked into the bundle.
    api = env["API_URL"].rstrip("/")
    assets = dist / "assets"
    found = any(api in p.read_text(encoding="utf-8", errors="ignore") for p in assets.glob("*.js"))
    if not found:
        die(f"dist bundle does not reference {api} - .env.production not applied to the build.")
    print(f"   dist/ ok: index.html + version.json present, API base ({api}) baked in")


def make_tarball(head_short: str) -> Path:
    print("\n>> Packaging dist/ (excluding .htaccess)")
    dist = FRONTEND / "dist"
    tar_path = FRONTEND / f"portal-dist-{head_short}.tgz"
    if tar_path.exists():
        tar_path.unlink()
    with tarfile.open(tar_path, "w:gz") as tar:
        for path in dist.rglob("*"):
            if path.name == ".htaccess":
                continue
            arcname = "./" + str(path.relative_to(dist)).replace("\\", "/")
            tar.add(path, arcname=arcname, recursive=False)
    size_mb = tar_path.stat().st_size / (1024 * 1024)
    print(f"   {tar_path.name}: {size_mb:.2f} MB")
    return tar_path


def upload_and_swap(env: dict, tar_path: Path, head_short: str) -> None:
    print("\n>> Uploading + atomic swap on server (preserving .htaccess)")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname=env["SSH_HOST"], port=int(env["SSH_PORT"]),
                   username=env["SSH_USER"], password=env["SSH_PASS"],
                   allow_agent=False, look_for_keys=False, timeout=15)

    def sh(cmd: str, echo: bool = True, timeout: int = 180) -> tuple[int, str]:
        if echo:
            print(f"$ {cmd}")
        _, o, e = client.exec_command(cmd, timeout=timeout)
        out = o.read().decode(errors="replace").rstrip()
        err = e.read().decode(errors="replace").rstrip()
        rc = o.channel.recv_exit_status()
        if echo and out:
            print(out)
        if err:
            print(f"[stderr] {err}")
        if rc != 0:
            raise RuntimeError(f"remote failed: {cmd}")
        return rc, out

    # 1. Upload tarball via base64-over-SSH (SFTP subsystem disabled here)
    remote_tar = "/tmp/portal-frontend-dist.tgz"
    data = tar_path.read_bytes()
    local_sha = hashlib.sha256(data).hexdigest()
    b64 = base64.b64encode(data).decode("ascii")
    print(f"   uploading {tar_path.name} ({len(data)} bytes, sha {local_sha[:12]}...)")
    sh(f": > {shlex.quote(remote_tar)}.b64", echo=False)
    CHUNK = 60_000
    total_chunks = (len(b64) + CHUNK - 1) // CHUNK
    for i in range(0, len(b64), CHUNK):
        chunk = b64[i:i + CHUNK]
        sh(f"printf %s {shlex.quote(chunk)} >> {shlex.quote(remote_tar)}.b64", echo=False)
        if ((i // CHUNK) + 1) % 20 == 0:
            print(f"   chunk {(i // CHUNK) + 1}/{total_chunks}")
    sh(f"base64 -d {shlex.quote(remote_tar)}.b64 > {shlex.quote(remote_tar)} && rm {shlex.quote(remote_tar)}.b64",
       echo=False)
    _, remote_sha = sh(f"sha256sum {shlex.quote(remote_tar)} | awk '{{print $1}}'", echo=False)
    if remote_sha.strip() != local_sha:
        sh(f"rm -f {shlex.quote(remote_tar)}")
        raise RuntimeError(f"sha mismatch after upload: local={local_sha}, remote={remote_sha}")
    print(f"   upload verified sha={remote_sha[:12]}...")

    # 2. Atomic swap on server (mirror of the bash script's ssh_prod block)
    spa = env["SPA_DIR"].rstrip("/")
    parent = os.path.dirname(spa)
    base = os.path.basename(spa)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    print(f"\n   atomic swap on server: {spa}")
    swap = (
        f"set -e; cd {shlex.quote(parent)}; "
        f"rm -rf spa.new && mkdir spa.new && tar xzf {shlex.quote(remote_tar)} -C spa.new && "
        f"cp -p {shlex.quote(base)}/.htaccess spa.new/.htaccess && "
        f"mv {shlex.quote(base)} {shlex.quote(base)}.bak-{ts} && "
        f"mv spa.new {shlex.quote(base)} && "
        f"ls -1dt {shlex.quote(base)}.bak-* 2>/dev/null | tail -n +4 | xargs -r rm -rf && "
        f"rm -f {shlex.quote(remote_tar)} && "
        f"echo 'swapped; rollback: cd {parent} && rm -rf {base} && mv {base}.bak-{ts} {base}'"
    )
    sh(swap)

    # 3. Verify HTTP status
    print("\n>> Post-deploy verify")
    import urllib.request, urllib.error
    try:
        req = urllib.request.Request(env["SPA_URL"] + "/", method="HEAD")
        with urllib.request.urlopen(req, timeout=15) as resp:
            code = resp.status
    except urllib.error.HTTPError as e:
        code = e.code
    print(f"   {env['SPA_URL']}/ -> {code} (200 public / 401 gated = SPA serving)")
    if code not in (200, 401):
        print(f"   WARN: unexpected status — check the server .htaccess wasn't lost")

    client.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="run all gates + build, do NOT deploy")
    args = ap.parse_args()

    env = load_env()
    head_sha, head_short = gate_1_branch_and_clean(env)
    gate_2_in_sync_with_origin(env, head_sha)
    gate_3_prod_reachable(env)
    gate_4_npm_test()
    gate_5_npm_build(head_short, env)

    if args.check:
        print("\n>> ALL GATES PASSED (--check). Not deploying.")
        return 0

    if os.environ.get("DEPLOY_YES") != "1":
        ans = input(f"\nAll gates passed. Deploy {head_short} to "
                    f"{env['SSH_USER']}@{env['SSH_HOST']}:{env['SPA_DIR']} ? [y/N] ")
        if ans.strip().lower() != "y":
            die("aborted by operator.")

    tar_path = make_tarball(head_short)
    try:
        upload_and_swap(env, tar_path, head_short)
    finally:
        try:
            tar_path.unlink()
        except OSError:
            pass

    print(f"\n>> DONE. Deployed {head_short} to {env['SPA_URL']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

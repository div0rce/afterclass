#!/usr/bin/env bash
# Operator host releases (README.md). Runs on the host.
#   release.sh ship <commit> [web] [--stage]
#                               what ship.sh runs: read the tree from stdin into ~/quad/app.new, then
#                               build a release from it, prove it on spare ports and switch to it.
#                               `web` rebuilds only the web app and carries the api and database
#                               trees over from the live release. `--stage` stops before the switch.
#   release.sh [web] [--stage]  the same from the tree already in ~/quad/app.new
#   release.sh switch <dir>     make a release that is on disk the live one
#   release.sh rollback         go back to the release that was live before the last switch
# Nothing live changes until the new parts have answered on their spare ports, and a release whose
# services do not restart, or that does not answer through the edge after the switch, is switched
# back. One release runs at a time. release.test.sh covers the switch, the lock and the upload.
set -euo pipefail
Q="$HOME/quad"
XDG_RUNTIME_DIR="/run/user/$(id -u)"
export XDG_RUNTIME_DIR
PATH="$(dirname "$(readlink -f "$Q/bin/node")"):$PATH"

# Settings are read in a subshell, so secrets and NODE_ENV never reach the build.
setting() { (. "$Q/quad.env"; printf %s "${!1:-}"); }
TENANT=$(setting QUAD_TENANT_HOSTS); TENANT=${TENANT#*=}; TENANT=${TENANT%%,*}
bind=$(setting QUAD_EDGE_BIND); site=$(setting QUAD_SITE_ADDRESS)
# ponytail: assumes the tunnel layout this folder documents (QUAD_SITE_ADDRESS is `:<port>`).
EDGE="http://${bind:-127.0.0.1}:${site##*:}"

fail() { echo "release: $*" >&2; exit 1; }

# One release at a time, from the first uploaded byte to the switch. The kernel drops the lock with
# the process, so a release that is killed leaves nothing behind to clean up.
if [ -z "${QUAD_RELEASE_LOCKED:-}" ]; then
  mkdir -p "$Q/run"
  exec 9>"$Q/run/release.lock"
  flock -n 9 || fail "another release is running on this host; nothing was changed"
  export QUAD_RELEASE_LOCKED=1
fi

# True once a URL answers below a status (default: anything but a server error; a campus with no
# open canvas answers 404).
answers() { # url [below]
  local code
  for _ in $(seq 20); do
    code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: $TENANT" "$1" || true)
    if [ "$code" -ge 200 ] && [ "$code" -lt "${2:-500}" ]; then return 0; fi
    sleep 1
  done
  return 1
}

# Start one part of a release on a spare port with the live settings; stop unless it answers.
try() { # unit dir port path command...
  local unit=$1 dir=$2 port=$3 path=$4 ok=0; shift 4
  systemctl --user stop "$unit" 2>/dev/null || true
  systemd-run --user --quiet --collect --unit="$unit" -p EnvironmentFile="$Q/quad.env" \
    -p WorkingDirectory="$dir" -E HOST=127.0.0.1 -E HOSTNAME=127.0.0.1 -E PORT="$port" "$@"
  answers "http://127.0.0.1:$port$path" 400 && ok=1
  [ "$ok" = 1 ] || journalctl --user -u "$unit" -n 20 --no-pager >&2 || true
  systemctl --user stop "$unit" 2>/dev/null || true
  [ "$ok" = 1 ] || fail "$unit did not answer on :$port$path; nothing was switched"
}

# Point `current` at a release and restart only what differs from the one it replaces: a web-only
# release shares its api files with the release before it, so the API and its sockets stay up.
# Fails as soon as a unit will not restart.
flip() { # to from
  ln -sfn "$1" "$Q/current" &&
    { [ "$1/api/dist/index.js" -ef "$2/api/dist/index.js" ] || systemctl --user restart quad-api; } &&
    systemctl --user restart quad-web &&
    { cmp -s "$1/Caddyfile" "$2/Caddyfile" || systemctl --user restart quad-edge; }
}

switch() { # dir
  local new old
  new=$(readlink -f "$1"); old=$(readlink -f "$Q/current")
  [ -f "$new/web/apps/web/server.js" ] || fail "$1 is not a release"
  if [ "$new" = "$old" ]; then echo "release: $new is already live"; return 0; fi
  if flip "$new" "$old" && answers "$EDGE/" 400 && answers "$EDGE/api/v1/canvas/current"; then
    echo "$old" > "$Q/run/previous-release"
    echo "release: live is $new (before: $old)"
  else
    echo "release: $new did not come up behind the edge; going back to $old" >&2
    flip "$old" "$new" || echo "release: $old did not restart cleanly either: systemctl --user status 'quad-*'" >&2
    exit 1
  fi
}

case "${1:-}" in
  switch) switch "${2:?release.sh switch <dir>}"; exit ;;
  rollback) switch "$(cat "$Q/run/previous-release")"; exit ;;
  ship) # commit [web] [--stage], with the tree as a gzipped tar on stdin
    rev=${2:?release.sh ship <commit>}; shift 2
    rm -rf "$Q/app.in"; mkdir -p "$Q/app.in" "$Q/app.new"
    tar -xzf - -C "$Q/app.in"
    echo "$rev" > "$Q/app.in/REVISION"
    # What is excluded is built on this host; without the list --delete would remove node_modules.
    rsync -rlpt --delete -c --exclude node_modules --exclude .next --exclude .turbo --exclude dist \
      --exclude '*.tsbuildinfo' --exclude next-env.d.ts --exclude packages/db/src/generated \
      "$Q/app.in/" "$Q/app.new/"
    rm -rf "$Q/app.in"
    # The rest is the shipped tree's own copy of this script, still under the lock.
    exec bash "$Q/app.new/deploy/host/release.sh" "$@" ;;
esac
part=all stage=0
for arg in "$@"; do
  case "$arg" in
    web) part=web ;;
    --stage) stage=1 ;;
    *) fail "unknown argument: $arg" ;;
  esac
done

cd "$Q/app.new"
live=$(readlink -f "$Q/current")
R="$Q/releases/$(date +%Y%m%d-%H%M%S)"
pnpm install --frozen-lockfile
if [ "$part" = web ]; then
  pnpm exec turbo run build --filter=web
  cp -al "$live" "$R"
  rm -rf "$R/web"
else
  pnpm exec turbo run build --filter=api --filter=web
  mkdir -p "$R"
  pnpm --filter api deploy --prod "$R/api"
  cp apps/api/package.json "$R/api/"
  pnpm --filter @quad/db deploy "$R/db"
fi
cp -r apps/web/.next/standalone "$R/web"
cp -r apps/web/.next/static "$R/web/apps/web/.next/"
[ ! -d apps/web/public ] || cp -r apps/web/public "$R/web/apps/web/"
# --remove-destination: after `cp -al` these names are hard links into the live release.
cp --remove-destination deploy/Caddyfile "$R/Caddyfile"
[ ! -f REVISION ] || cp --remove-destination REVISION "$R/REVISION"

# The edge config has to be the one that reads this host's upstreams. A config that ignores them is
# still valid Caddy, and would only show itself the next time the edge restarts.
(set -a; . "$Q/quad.env"; set +a
  "$Q/bin/caddy" adapt --config "$R/Caddyfile" --adapter caddyfile 2>/dev/null | grep -q "\"$QUAD_API_UPSTREAM\"") ||
  fail "deploy/Caddyfile does not send /api to QUAD_API_UPSTREAM; nothing was switched"

if [ "$part" = all ]; then
  "$Q/bin/backup.sh" # a dump from just before the migration
  (set -a; . "$Q/quad.env"; set +a; cd "$R/db" && node node_modules/prisma/build/index.js migrate deploy)
  try quad-try-api "$R/api" 3011 /readyz "$Q/bin/node" dist/index.js
fi
try quad-try-web "$R/web" 3012 / "$Q/bin/node" apps/web/server.js

# Keep the copy that `rollback` and `switch` are run from in step with the release.
cp --remove-destination deploy/host/release.sh "$Q/bin/release.sh"
if [ "$stage" = 1 ]; then
  echo "release: staged $R (not live). To switch: $Q/bin/release.sh switch $R"
  exit 0
fi
switch "$R"

# Host jobs that ship with the tree: the health check (with WAL compression and the disk alert), the
# backups and the weekly restore check (README.md).
mkdir -p "$HOME/.config/systemd/user"
cp --remove-destination deploy/host/healthcheck.sh deploy/host/restore-check.sh deploy/host/backup.sh deploy/host/basebackup.sh deploy/host/walpack.sh "$Q/bin/" &&
  cp deploy/host/systemd/quad-restore-check.service deploy/host/systemd/quad-restore-check.timer \
    "$HOME/.config/systemd/user/" &&
  systemctl --user daemon-reload && systemctl --user enable --now quad-restore-check.timer ||
  fail "$R is live, but the host jobs were not installed; install them by hand (deploy/host/README.md)"

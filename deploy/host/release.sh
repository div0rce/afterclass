#!/usr/bin/env bash
# Operator host releases (README.md). Runs on the host, from the tree ship.sh sends to ~/quad/app.new.
#   release.sh [web] [--stage]  build a release, prove it on spare ports, then switch to it.
#                               `web` rebuilds only the web app and carries the api and database
#                               trees over from the live release. `--stage` stops before the switch.
#   release.sh switch <dir>     make a release that is on disk the live one
#   release.sh rollback         go back to the release that was live before the last switch
# Nothing live changes until the new parts have answered on their spare ports, and a release that
# does not answer through the edge after the switch is switched back.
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
flip() { # to from
  ln -sfn "$1" "$Q/current"
  [ "$1/api/dist/index.js" -ef "$2/api/dist/index.js" ] || systemctl --user restart quad-api
  systemctl --user restart quad-web
  cmp -s "$1/Caddyfile" "$2/Caddyfile" || systemctl --user restart quad-edge
}

switch() { # dir
  local new old
  new=$(readlink -f "$1"); old=$(readlink -f "$Q/current")
  [ -f "$new/web/apps/web/server.js" ] || fail "$1 is not a release"
  if [ "$new" = "$old" ]; then echo "release: $new is already live"; return 0; fi
  flip "$new" "$old"
  if answers "$EDGE/" 400 && answers "$EDGE/api/v1/canvas/current"; then
    echo "$old" > "$Q/run/previous-release"
    echo "release: live is $new (before: $old)"
  else
    echo "release: $new does not answer through the edge; going back to $old" >&2
    flip "$old" "$new"
    exit 1
  fi
}

case "${1:-}" in
  switch) switch "${2:?release.sh switch <dir>}"; exit ;;
  rollback) switch "$(cat "$Q/run/previous-release")"; exit ;;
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

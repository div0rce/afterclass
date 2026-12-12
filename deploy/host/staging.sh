#!/usr/bin/env bash
# Staging on the operator host, loopback only (docs/DEPLOYMENT.md §6). Runs on the host, beside
# production and touching none of it: its own database (quad_staging, in production's Postgres), its
# own Redis server (a spare port, no persistence), its own API unit, its own load-test secret.
#   staging.sh up                          build ~/quad-staging/app if needed, create, migrate and seed
#                                          quad_staging, start the staging Redis and API. QUAD_PLACE_*
#                                          variables in the caller's environment (group commit,
#                                          docs/PERFORMANCE.md §21c) are passed to the staging API
#   staging.sh status                      what is running, and production's health
#   staging.sh load <clients> [rate] [s]   one socket load step (rate 5 by default, at most 20; 60 s),
#                                          production checked before and after; report kept in reports/
#   staging.sh replay                      the replay check on quad_staging; report kept in reports/
#   staging.sh down                        stop both units (the staging Redis keeps nothing on disk), drop quad_staging,
#                                          delete the secret. reports/ stays
# The source tree comes first, from a checkout (REVISION names the commit in the reports):
#   git archive <ref> | ssh <host> "rm -rf quad-staging/app && mkdir -p quad-staging/app &&
#     tar -x -C quad-staging/app && echo $(git rev-parse <ref>) > quad-staging/app/REVISION"
set -euo pipefail
Q="$HOME/quad" S="$HOME/quad-staging"
APP="$S/app" ENVF="$S/staging.env" REPORTS="$S/reports" DB=quad_staging
API_PORT=${STAGING_API_PORT:-3021} REDIS_PORT=${STAGING_REDIS_PORT:-6391}
TENANT_HOST=quad.staging.localhost PLATFORM_HOST=staging.afterclass.localhost
XDG_RUNTIME_DIR="/run/user/$(id -u)"
export XDG_RUNTIME_DIR
PATH="$(dirname "$(readlink -f "$Q/bin/node")"):$PATH"
B="$Q/env/bin"
# Production's ports, and Redis's default: staging never takes one.
RESERVED=" 3000 3001 3002 3011 3012 5432 6379 8088 8090 "

fail() { echo "staging: $*" >&2; exit 1; }
# Checked for every command: down and load talk to these ports too.
for p in "$API_PORT" "$REDIS_PORT"; do
  case "$RESERVED" in *" $p "*) fail "port $p is production's";; esac
done

# Production's database URL with another database name. Read in a subshell and never printed.
# shellcheck source=/dev/null
db_url() { (. "$Q/quad.env"; base=${DATABASE_URL%%\?*}; printf %s "${base%/*}/$1${DATABASE_URL#"$base"}"); }
psql_admin() { "$B/psql" "$(db_url postgres)" -Xq -v ON_ERROR_STOP=1 "$@"; }

prod_ready() { curl -s -m 5 http://127.0.0.1:8088/readyz | grep -q '"ready":true'; }
load1() { cut -d' ' -f1 /proc/loadavg; }
over() { awk -v l="$1" -v c="$(nproc)" 'BEGIN { exit !(l > c) }'; }

# Production's readiness, load and memory, logged to reports/health.log. Stops on a failed readyz,
# or on a load average above the core count that is still there 30 s later.
health() { # label
  mkdir -p "$REPORTS"
  local load ok=ok
  load=$(load1)
  if over "$load"; then sleep 30; load=$(load1); fi
  prod_ready || ok=FAILED
  echo "$(date -u +%FT%TZ) $1: production readyz $ok, load $load on $(nproc) cores, $(free -m | awk '/^Mem:/ {print $7}') MB available" | tee -a "$REPORTS/health.log" >&2
  [ "$ok" = ok ] || fail "production readyz failed ($1); stop here"
  ! over "$load" || fail "load average $load stays above $(nproc) cores ($1); stop here"
}

port_free() { [ -z "$(ss -ltnH "sport = :$1")" ]; }

up() {
  [ -f "$APP/package.json" ] || fail "no source tree at $APP; send one with git archive first"
  systemctl --user is-active -q qstaging-api && fail "staging is already up; run staging.sh down first"
  for p in "$API_PORT" "$REDIS_PORT"; do port_free "$p" || fail "port $p is in use"; done
  health "before staging up"
  [ -f "$APP/apps/api/dist/index.js" ] || (cd "$APP" && pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=api)

  # The secret exists only in this mode-600 file, which the API unit reads.
  (umask 077
    printf '%s\n' NODE_ENV=production HOST=127.0.0.1 "PORT=$API_PORT" "DATABASE_URL='$(db_url "$DB")'" \
      "REDIS_URL=redis://127.0.0.1:$REDIS_PORT" "QUAD_TENANT_HOSTS=rutgers=$TENANT_HOST" \
      "AFTERCLASS_PLATFORM_HOST=$PLATFORM_HOST" QUAD_DYNAMIC_COOLDOWN=1 \
      "SYNTHETIC_SIGNIN_SECRET=$(openssl rand -hex 32)" > "$ENVF"
    env | grep '^QUAD_PLACE_' >> "$ENVF" || true)

  psql_admin -c "CREATE DATABASE $DB"
  (cd "$APP/packages/db" && DATABASE_URL="$(db_url "$DB")" pnpm exec prisma migrate deploy)
  "$B/psql" "$(db_url "$DB")" -Xq -v ON_ERROR_STOP=1 \
    -c "INSERT INTO \"Tenant\" (id, slug, \"publicTitle\", status, \"updatedAt\") VALUES ('ten_rutgers', 'rutgers', 'Rutgers Quad', 'active', now())" \
    -c "INSERT INTO \"Canvas\" (id, \"tenantId\", \"termLabel\", status, width, height, \"updatedAt\") VALUES ('staging_canvas', 'ten_rutgers', 'STAGING', 'active', 256, 256, now())"

  # A Redis server of its own: pub/sub ignores the logical database, so another db number on
  # production's server would carry staging's fan-out to production's API.
  mkdir -p "$S/redis"
  systemd-run --user --quiet --collect --unit=qstaging-redis "$B/redis-server" \
    --bind 127.0.0.1 --port "$REDIS_PORT" --save '' --appendonly no --dir "$S/redis"
  systemd-run --user --quiet --collect --unit=qstaging-api -p EnvironmentFile="$ENVF" \
    -p WorkingDirectory="$APP/apps/api" "$(command -v node)" dist/index.js
  for _ in $(seq 30); do
    if curl -s -m 2 -H "Host: $TENANT_HOST" "http://127.0.0.1:$API_PORT/readyz" | grep -q '"ready":true'; then
      echo "staging: up at http://$TENANT_HOST:$API_PORT (loopback), revision $(cat "$APP/REVISION" 2>/dev/null || echo unknown)"
      health "after staging up"
      return 0
    fi
    sleep 1
  done
  journalctl --user -u qstaging-api -n 30 --no-pager >&2 || true
  fail "the staging API did not become ready; run staging.sh down"
}

status() {
  for u in qstaging-api qstaging-redis; do echo "$u: $(systemctl --user is-active "$u" 2>/dev/null || true)"; done
  echo "staging readyz: $(curl -s -m 2 -H "Host: $TENANT_HOST" "http://127.0.0.1:$API_PORT/readyz" || echo none)"
  health status
}

load() { # clients [rate] [duration]
  local clients=${1:?usage: staging.sh load <clients> [rate] [duration]} rate=${2:-5} duration=${3:-60} out code secret
  [ "$rate" -ge 1 ] && [ "$rate" -le 20 ] || fail "rate must be 1 to 20"
  systemctl --user is-active -q qstaging-api || fail "staging is not up"
  secret=$(sed -n 's/^SYNTHETIC_SIGNIN_SECRET=//p' "$ENVF")
  health "before $clients sockets at $rate/s"
  out="$REPORTS/$(date -u +%Y%m%dT%H%M%SZ)-c$clients-r$rate.json"
  set +e
  LOAD_SYNTHETIC_SECRET=$secret node "$APP/scripts/load/socket-load.mjs" --local \
    --target "http://$TENANT_HOST:$API_PORT" --metrics "http://127.0.0.1:$API_PORT/metrics" \
    --clients "$clients" --rate "$rate" --duration "$duration" --prefix stg > "$out"
  code=$?
  set -e
  health "after $clients sockets at $rate/s"
  echo "staging: report $out (harness exit $code)" >&2
  cat "$out"
  return "$code"
}

replay() {
  local out code=0
  out="$REPORTS/$(date -u +%Y%m%dT%H%M%SZ)-replay.json"
  mkdir -p "$REPORTS"
  DATABASE_URL="$(db_url "$DB")" node "$APP/scripts/replay-db.mjs" > "$out" || code=$?
  echo "staging: report $out (replay exit $code: 1 is a divergence)" >&2
  cat "$out"
  return "$code"
}

down() {
  systemctl --user stop qstaging-api 2>/dev/null || true
  rm -f "$ENVF" # the secret goes first, whatever fails after
  # The staging Redis keeps nothing on disk, so stopping it empties it.
  systemctl --user stop qstaging-redis 2>/dev/null || true
  rm -rf "$S/redis"
  psql_admin -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
  echo "staging: down; reports kept in $REPORTS" >&2
  health "after staging down"
}

case "${1:-}" in
  up | status | replay | down) "$1" ;;
  load) shift; load "$@" ;;
  *) fail "usage: staging.sh up | status | load <clients> [rate] [duration] | replay | down" ;;
esac

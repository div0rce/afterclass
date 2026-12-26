#!/usr/bin/env bash
# Afterclass — the look check, start to finish (docs/TESTING.md §5.3). It builds this branch and the
# commit it started from, runs each against its own fresh database, photographs every screen of both
# (scripts/look/capture.mjs) and sets them side by side (scripts/look/compare.mjs).
#
#   pnpm test:look                 # against where this branch left origin/main
#   pnpm test:look -- <commit>     # against another commit
#   LOOK_ONLY=/arcade,/room pnpm test:look    # only those pages
#
# It needs a LOCAL Postgres it may create and drop databases in, a local Redis, and the three
# hostnames in /etc/hosts (afterclass.localhost quad.afterclass.localhost rutgers.localhost), like the
# other browser suites. The report lands in .look/report/index.html.
#
#   LOOK_PG   postgresql://quad:quad@127.0.0.1:5432   (no database name; look_base and look_head are made)
#   LOOK_REDIS redis://127.0.0.1:6379                 (databases 11 and 12 are emptied and used)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="${LOOK_WORK:-$ROOT/.look}"
PG="${LOOK_PG:-postgresql://quad:quad@127.0.0.1:5432}"
REDIS="${LOOK_REDIS:-redis://127.0.0.1:6379}"
case "$PG" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing to run: LOOK_PG is not a local database server." >&2; exit 2 ;;
esac

cd "$ROOT"
[ "${1:-}" = "--" ] && shift # pnpm hands the separator on
BASE="$(git merge-base HEAD "${1:-origin/main}")"
# LOOK_SELF=1 sets the last commit of this branch against itself and expects no difference: is the check steady?
if [ -n "${LOOK_SELF:-}" ]; then
  BASE="$(git rev-parse HEAD)"
elif [ "$BASE" = "$(git rev-parse HEAD)" ]; then
  echo "look: this is the commit it would be compared with; nothing to check."
  exit 0
fi
mkdir -p "$WORK"
PIDS=()
stop() { for pid in "${PIDS[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; done; }
trap stop EXIT

# ---- The commit this branch started from, in a folder of its own ---------------------------------------
if [ "$(git -C "$WORK/base" rev-parse HEAD 2>/dev/null || true)" != "$BASE" ]; then
  git worktree remove --force "$WORK/base" 2>/dev/null || rm -rf "$WORK/base"
  git worktree prune
  git worktree add --detach "$WORK/base" "$BASE" >/dev/null
fi

# The games every browser suite turns on, and Blackout on its second night, whatever day it is.
node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const day = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(at);
  const games = JSON.parse(readFileSync(process.argv[1], "utf8"));
  writeFileSync(process.argv[2], JSON.stringify({ ...games, blackout: { enabled: true, firstDay: day(Date.now() - 86400000) } }));
' "$ROOT/scripts/e2e-games.json" "$WORK/games.json"

# One side: build it, give it a fresh database, start it. $1 name, $2 folder, $3 first port, $4 Redis database.
start() {
  local name="$1" dir="$2" port="$3" rdb="$4"
  local api=$((port)) web=$((port + 1)) edge=$((port + 2))
  export DATABASE_URL="$PG/look_$name" REDIS_URL="$REDIS/$rdb"
  export QUAD_TENANT_HOSTS=rutgers=quad.afterclass.localhost AFTERCLASS_PLATFORM_HOST=afterclass.localhost QUAD_COOKIE_INSECURE=1
  export API_PROXY_ORIGIN="http://127.0.0.1:$api" AFTERCLASS_GAMES_FILE="$WORK/$name/games.json" PUSH_DEV_LOG=1
  # One weather over the rooms, whatever it is doing outside.
  export WEATHER=clear
  mkdir -p "$WORK/$name"
  # A copy of its own: a flow turns a game on in one side's file while the other is still being photographed.
  cp "$WORK/games.json" "$AFTERCLASS_GAMES_FILE"
  echo "look: building $name ($(git -C "$dir" rev-parse --short HEAD))"
  (cd "$dir" && pnpm install --frozen-lockfile --prefer-offline >"$WORK/$name/build.log" 2>&1 && pnpm exec turbo run build --filter=api --filter=web >>"$WORK/$name/build.log" 2>&1) || { tail -n 40 "$WORK/$name/build.log"; exit 1; }
  psql "$PG/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS look_$name WITH (FORCE)" -c "CREATE DATABASE look_$name"
  node -e "const [h, p, d] = process.argv.slice(1); const s = require('node:net').connect(Number(p), h, () => s.end('SELECT ' + d + '\r\nFLUSHDB\r\nQUIT\r\n')); s.resume(); s.on('error', (e) => { console.error('Redis: ' + e.message); process.exit(1); });" "$(echo "$REDIS" | sed -E 's#^redis://([^:/]+).*#\1#')" "$(echo "$REDIS" | sed -E 's#^redis://[^:/]+:?([0-9]*).*#\1#;s#^$#6379#')" "$rdb"
  (cd "$dir" && pnpm --filter @quad/db run db:migrate:deploy >>"$WORK/$name/build.log" 2>&1) || { tail -n 40 "$WORK/$name/build.log"; exit 1; }
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "INSERT INTO \"Tenant\"(id,slug,\"publicTitle\",status,\"updatedAt\") VALUES ('ten_rutgers','rutgers','Rutgers Quad','active',now()) ON CONFLICT (id) DO NOTHING;"
  (cd "$dir/apps/api" && PORT=$api TRUST_PROXY=loopback exec node dist/index.js >"$WORK/$name/api.log" 2>&1 </dev/null) &
  PIDS+=($!)
  (cd "$dir/apps/web" && exec node node_modules/next/dist/bin/next start -p $web >"$WORK/$name/web.log" 2>&1 </dev/null) &
  PIDS+=($!)
  (cd "$dir" && EDGE_PORT=$edge EDGE_API="http://127.0.0.1:$api" EDGE_WEB="http://127.0.0.1:$web" exec node scripts/dev-edge.mjs >"$WORK/$name/edge.log" 2>&1 </dev/null) &
  PIDS+=($!)
  for _ in $(seq 1 90); do
    if curl --fail --silent "http://afterclass.localhost:$edge/" >/dev/null && curl --fail --silent "http://127.0.0.1:$api/readyz" >/dev/null; then return 0; fi
    sleep 1
  done
  echo "look: the $name stack did not come up" >&2
  tail -n 40 "$WORK/$name/api.log" "$WORK/$name/web.log" >&2
  exit 1
}

# One side photographed. $1 name, $2 folder, $3 first port.
shoot() {
  local name="$1" dir="$2" port="$3"
  rm -rf "$WORK/$name/screens"
  DATABASE_URL="$PG/look_$name" E2E_URL="http://afterclass.localhost:$((port + 2))" E2E_API_LOG="$WORK/$name/api.log" \
    AFTERCLASS_GAMES_FILE="$WORK/$name/games.json" LOOK_OUT="$WORK/$name/screens" LOOK_APP="$dir/apps/web/src/app" LOOK_MAIL="$dir/apps/api/dist" LOOK_GAMES="$WORK/$name/games.json" node "$ROOT/scripts/look/capture.mjs" | sed "s/^/$name /"
}

start base "$WORK/base" 3111 11
start head "$ROOT" 3121 12
# Both at once: the two sides are photographed in the same minutes of the same day.
shoot base "$WORK/base" 3111 &
one=$!
shoot head "$ROOT" 3121 &
two=$!
wait "$one"
wait "$two"
stop
rm -rf "$WORK/report"
LOOK_BASE="$BASE" node "$ROOT/scripts/look/compare.mjs" "$WORK/base/screens" "$WORK/head/screens" "$WORK/report"

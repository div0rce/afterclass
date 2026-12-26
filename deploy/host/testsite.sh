#!/usr/bin/env bash
# The private test site (docs/DEPLOYMENT.md §6a): the whole app on the operator host, beside
# production and sharing nothing with it but the machine, behind a sign-in wall that lets one person
# through. Runs on the host. Everything it owns is under ~/afterclass-test and in units named
# actest-*; it reads ~/quad (the programs in bin/ and env/, and the settings to compare against) and
# never writes there.
#   testsite.sh check                    can this machine carry it? Reads only; exit 1 names what stops it
#   testsite.sh setup <root host> <your email>
#                                        once: settings, secrets, an empty Postgres of its own, the units
#   testsite.sh take <commit>            adopt the tree unpacked in ~/afterclass-test/app.in (see below)
#   testsite.sh build                    build the adopted tree at low priority and make it the release
#   testsite.sh up                       migrate, seed an empty database, start everything but the tunnel
#   testsite.sh status                   what is running, on which commit, and production's health
#   testsite.sh staff <username>         make one test account an admin (test database only)
#   testsite.sh demo [--friend <username>] [prompts.json ...]
#                                        made-up players and something on in every room (test database only)
#   testsite.sh tunnel-login             prints the link to approve in a browser, on any device
#   testsite.sh tunnel-create            a tunnel and DNS names of its own; then forgets the approval
#   testsite.sh access <team> <aud tag>  the sign-in wall the tunnel must see before it passes a request
#   testsite.sh open | close             start or stop the tunnel; open stops again unless the wall answers
#   testsite.sh down                     stop everything; data stays
#   testsite.sh watch                    what the timer runs: step aside when production needs the machine
#   testsite.sh destroy --yes            stop, remove the units and delete ~/afterclass-test
# The tree comes from a checkout, as with releases (only what is committed at the ref):
#   git archive --format=tar.gz <ref> | ssh <host> 'rm -rf afterclass-test/app.in &&
#     mkdir -p afterclass-test/app.in && tar -xzf - -C afterclass-test/app.in &&
#     bash afterclass-test/app.in/deploy/host/testsite.sh take <commit>'
set -euo pipefail
Q="$HOME/quad" T="$HOME/afterclass-test"
APP="$T/app" REL="$T/release" ENVF="$T/test.env" UNITS="$HOME/.config/systemd/user"
DB=afterclass_test DBUSER=actest CAMPUS=rutgers CAMPUS_ID=ten_rutgers TUNNEL=afterclass-test
# The addresses the campus signs in with (packages/config/src/tenants.ts): the owner's must be one,
# or the one address the site may write to could never sign in.
CAMPUS_DOMAINS=" rutgers.edu scarletmail.rutgers.edu "
API_PORT=3031 WEB_PORT=3032 EDGE_PORT=8098 PG_PORT=5442 REDIS_PORT=6392
# The second API that `demo` runs for a minute; nothing outside this machine reaches it.
DEMO_PORT=3033
SERVICES="actest-postgres actest-redis actest-api actest-web actest-edge"
# Production's ports, staging's, and the defaults of Postgres and Redis: the test site never takes one.
RESERVED=" 3000 3001 3002 3011 3012 3021 5432 6379 6391 8088 8090 8192 "
# What it needs. Measured on the tree of 2026-12-23: 1.0 GB of node_modules, 0.25 GB for the release,
# and about 2 GB of memory at the peak of the web build.
NEED_DISK_GB=6 KEEP_FREE_PERCENT=15 NEED_BUILD_MB=3000 NEED_RUN_MB=1200
XDG_RUNTIME_DIR="/run/user/$(id -u)"
export XDG_RUNTIME_DIR
[ ! -e "$Q/bin/node" ] || PATH="$(dirname "$(readlink -f "$Q/bin/node")"):$PATH"
B="$Q/env/bin"

fail() { echo "testsite: $*" >&2; exit 1; }
say() { echo "testsite: $*"; }

for p in $API_PORT $WEB_PORT $EDGE_PORT $PG_PORT $REDIS_PORT $DEMO_PORT; do
  case "$RESERVED" in *" $p "*) fail "port $p is production's";; esac
done

# One setting from a settings file, read in a subshell and never printed by this script.
# shellcheck source=/dev/null
setting() { ( [ -f "$1" ] || exit 0; . "$1"; printf %s "${!2:-}" ); }
mine() { setting "$ENVF" "$1"; }
ROOT=$(mine AFTERCLASS_PLATFORM_HOST)
GAME_HOST="quad.$ROOT"
psql_test() { "$B/psql" "$(mine DATABASE_URL)" -Xq -v ON_ERROR_STOP=1 "$@"; }
active() { systemctl --user is-active -q "$1" > /dev/null 2>&1; }
port_free() { [ -z "$(ss -ltnH "sport = :$1" 2>/dev/null)" ]; }

# --- production comes first -------------------------------------------------------------------

prod_installed() { [ -f "$Q/quad.env" ]; }
prod_ready() { curl -s -m 5 http://127.0.0.1:8088/readyz | grep -q '"ready":true'; }
load1() { cut -d' ' -f1 /proc/loadavg; }
over() { awk -v l="$1" -v c="$(nproc)" 'BEGIN { exit !(l > c) }'; }
free_mb() { awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo; }
disk_free_gb() { df -P "$HOME" | awk 'NR==2 { print int($4 / 1048576) }'; }
disk_free_percent() { df -P "$HOME" | awk 'NR==2 { print int($4 * 100 / $2) }'; }

# Production's readiness, the load and the memory, logged; stops on a failed readyz, or on a load
# above the core count that is still there 30 s later. The same rule staging.sh keeps.
health() { # label
  local load ok=ok
  mkdir -p "$T/run"
  load=$(load1)
  if over "$load"; then sleep 30; load=$(load1); fi
  if ! prod_installed; then ok="not checked (none here)"; elif ! prod_ready; then ok=FAILED; fi
  echo "$(date -u +%FT%TZ) $1: production readyz $ok, load $load on $(nproc) cores, $(free_mb) MB available, $(disk_free_percent)% of the disk free" | tee -a "$T/run/health.log" >&2
  [ "$ok" != FAILED ] || fail "production readyz failed ($1); stop here"
  ! over "$load" || fail "load average $load stays above $(nproc) cores ($1); stop here"
}

# A host is production's when it is one of its names, sits under its root (the browser would send
# production's session cookie there), or holds that root under itself.
prod_host() { # host
  local prod_root prod_tenant h
  prod_root=$(setting "$Q/quad.env" AFTERCLASS_PLATFORM_HOST); prod_tenant=$(setting "$Q/quad.env" QUAD_TENANT_HOSTS)
  for h in $prod_root $(printf %s "${prod_tenant#*=}" | tr ',;' '  '); do
    h=${h#*=}
    case "$1" in "$h" | *".$h") return 0;; esac
    case "$h" in *".$1") return 0;; esac
  done
  return 1
}

# The settings are refused before anything starts if they could reach production, real money or
# real people. Every rule names what to change.
guard() {
  [ -f "$ENVF" ] || fail "no settings yet; run testsite.sh setup <root host> <your email>"
  local db redis k theirs ours
  db=$(mine DATABASE_URL); redis=$(mine REDIS_URL)
  case "$db" in *"@127.0.0.1:$PG_PORT/$DB"*) ;; *) fail "DATABASE_URL must be the test database on 127.0.0.1:$PG_PORT";; esac
  [ "$redis" = "redis://127.0.0.1:$REDIS_PORT" ] || fail "REDIS_URL must be redis://127.0.0.1:$REDIS_PORT"
  [ -n "$ROOT" ] || fail "AFTERCLASS_PLATFORM_HOST is empty"
  [ "$(mine QUAD_TENANT_HOSTS)" = "$CAMPUS=$GAME_HOST" ] || fail "QUAD_TENANT_HOSTS must be $CAMPUS=$GAME_HOST"
  [ "$(mine QUAD_EDGE_BIND)" = 127.0.0.1 ] || fail "QUAD_EDGE_BIND must be 127.0.0.1: only the tunnel reaches the edge"
  ! grep -Eq '(sk|rk)_live_' "$ENVF" || fail "a live Stripe key is in $ENVF; the test site takes test-mode keys (sk_test_) or none"
  [ -z "$(mine TELNYX_API_KEY)" ] || fail "TELNYX_API_KEY is set; the test site sends no texts"
  [ -z "$(mine SYNTHETIC_SIGNIN_SECRET)" ] || fail "SYNTHETIC_SIGNIN_SECRET is set; load-test sign-in belongs on staging.sh"
  [ "$(mine QUAD_LOG_MAIL_TOKEN)" != 1 ] || fail "QUAD_LOG_MAIL_TOKEN=1 writes sign-in links to the journal; set it to 0"
  # Whichever way the mail key is given (RESEND_API_KEY or EMAIL_API_KEY), and with none at all.
  case "$(mine AFTERCLASS_MAIL_ONLY_TO)" in *?@?*) ;; *) fail "AFTERCLASS_MAIL_ONLY_TO names nobody; it must name the one address this site may write to";; esac
  [ "$(mine QUAD_API_UPSTREAM)" = "127.0.0.1:$API_PORT" ] || fail "QUAD_API_UPSTREAM must be 127.0.0.1:$API_PORT, the test API"
  [ "$(mine QUAD_WEB_UPSTREAM)" = "127.0.0.1:$WEB_PORT" ] || fail "QUAD_WEB_UPSTREAM must be 127.0.0.1:$WEB_PORT, the test web app"
  prod_installed || return 0
  ! prod_host "$ROOT" || fail "$ROOT is one of production's hosts or shares its domain; the test site takes a domain of its own"
  # No secret is shared with production. The mail key is the one exception, and only while the
  # setting above limits who the site may write to.
  for k in $(sed -n 's/^\([A-Z0-9_]*\(KEY\|SECRET\|PASSWORD\|TOKEN\|KEYRING\|URL\)\)=.*/\1/p' "$ENVF"); do
    # QUAD_LOG_MAIL_TOKEN is a switch that ends in TOKEN, not a secret: 0 on both sides is right.
    case "$k" in RESEND_API_KEY | QUAD_LOG_MAIL_TOKEN) continue ;; esac
    ours=$(mine "$k"); theirs=$(setting "$Q/quad.env" "$k")
    [ -z "$ours" ] || [ "$ours" != "$theirs" ] || fail "$k has production's value; the test site keeps its own"
  done
}

# --- check ------------------------------------------------------------------------------------

check() {
  local stop=0 f mb gb pc ms start
  line() { printf '%-5s %s\n' "$1" "$2"; [ "$1" != STOP ] || stop=1; }
  for f in "$Q/bin/node" "$Q/bin/caddy" "$Q/bin/cloudflared" "$B/initdb" "$B/postgres" "$B/psql" "$B/pg_isready" "$B/redis-server"; do
    [ -x "$f" ] || line STOP "missing $f (the test site runs production's programs; it installs none)"
  done
  for f in pnpm rsync curl openssl ss flock setsid; do command -v "$f" > /dev/null || line STOP "missing $f on PATH"; done
  systemctl --user show-environment > /dev/null 2>&1 || line STOP "systemctl --user does not answer for $(id -un)"
  [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] || line WARN "lingering is off: the test site would stop when you log out"
  if ! prod_installed; then line WARN "no production at $Q: nothing to protect or compare against"
  elif prod_ready; then line ok "production answers /readyz"
  else line STOP "production does not answer /readyz; fix that first"; fi
  if over "$(load1)"; then line STOP "load $(load1) is above the $(nproc) cores"; else line ok "load $(load1) on $(nproc) cores"; fi
  mb=$(free_mb)
  if [ "$mb" -lt "$NEED_RUN_MB" ]; then line STOP "$mb MB of memory available; running needs $NEED_RUN_MB"
  elif [ "$mb" -lt "$NEED_BUILD_MB" ]; then line WARN "$mb MB of memory available: enough to run, short of the $NEED_BUILD_MB the build wants. build will refuse until more is free"
  else line ok "$mb MB of memory available (build wants $NEED_BUILD_MB, running $NEED_RUN_MB)"; fi
  gb=$(disk_free_gb); pc=$(disk_free_percent)
  if [ -d "$APP/node_modules" ]; then line ok "$gb GB free, $pc% of the disk (already installed)"
  elif [ "$gb" -lt "$NEED_DISK_GB" ]; then line STOP "$gb GB free on the disk; the test site needs $NEED_DISK_GB"
  elif [ "$pc" -lt "$KEEP_FREE_PERCENT" ]; then line STOP "$pc% of the disk is free; production mails an alert under 10%, so the test site wants $KEEP_FREE_PERCENT% before it adds $NEED_DISK_GB GB"
  else line ok "$gb GB free, $pc% of the disk (the test site takes up to $NEED_DISK_GB GB)"; fi
  # How long the disk takes to make one small write durable, the cost production's commits pay.
  mkdir -p "$T/run"
  start=$(date +%s%N)
  dd if=/dev/zero of="$T/run/probe" bs=8k count=50 oflag=dsync 2> /dev/null
  ms=$(( ($(date +%s%N) - start) / 50000000 )); rm -f "$T/run/probe"
  if [ "$ms" -gt 40 ]; then line WARN "a durable write takes about $ms ms: the disk is busy or slow. The test database does not wait for the disk, but build when production is quiet"
  else line ok "a durable write takes about $ms ms"; fi
  for f in $API_PORT $WEB_PORT $EDGE_PORT $PG_PORT $REDIS_PORT; do
    port_free "$f" || active actest-postgres || line STOP "port $f is in use by something else"
  done
  [ "$stop" = 0 ] || fail "this machine is not ready for the test site (see STOP above)"
  say "this machine can carry the test site"
}

# --- setup ------------------------------------------------------------------------------------

unit() { # name description after memory-ceiling service-lines
  local name=$1 desc=$2 after=$3 memory=$4; shift 4
  cat > "$UNITS/$name.service" << EOF
[Unit]
Description=Afterclass test site: $desc
After=$after
[Service]
$*
Restart=always
RestartSec=3
# The test site yields to production: lowest priority for the CPU and the disk, a memory ceiling,
# and first in line when the kernel has to free memory.
Nice=10
IOSchedulingClass=idle
MemoryMax=$memory
OOMScoreAdjust=500
[Install]
WantedBy=default.target
EOF
}

write_units() {
  mkdir -p "$UNITS"
  unit actest-postgres "Postgres" "" 512M "ExecStart=$B/postgres -D $T/data/pg"
  unit actest-redis "Redis" "" 160M "ExecStart=$B/redis-server --bind 127.0.0.1 --port $REDIS_PORT --appendonly yes --dir $T/data/redis --protected-mode yes --maxmemory 96mb --maxmemory-policy noeviction"
  unit actest-api "API" "actest-postgres.service actest-redis.service" 640M "EnvironmentFile=$ENVF
Environment=HOST=127.0.0.1 PORT=$API_PORT
WorkingDirectory=$REL/api
ExecStart=$Q/bin/node dist/index.js"
  unit actest-web "web" "actest-api.service" 640M "EnvironmentFile=$ENVF
Environment=HOSTNAME=127.0.0.1 PORT=$WEB_PORT
WorkingDirectory=$REL/web
ExecStart=$Q/bin/node apps/web/server.js"
  # Its own admin socket: production's edge already holds Caddy's default, localhost:2019.
  unit actest-edge "edge" "actest-web.service actest-api.service" 160M "EnvironmentFile=$ENVF
Environment=CADDY_ADMIN=unix/$T/run/caddy-admin.sock
ExecStart=$Q/bin/caddy run --config $REL/Caddyfile --adapter caddyfile"
  unit actest-tunnel "tunnel" "network-online.target actest-edge.service" 160M "ExecStart=$Q/bin/cloudflared tunnel --no-autoupdate --config $T/tunnel/config.yml run"
  cat > "$UNITS/actest-watch.service" << EOF
[Unit]
Description=Afterclass test site: step aside when production needs the machine
[Service]
Type=oneshot
ExecStart=/usr/bin/env bash $T/bin/testsite.sh watch
EOF
  cat > "$UNITS/actest-watch.timer" << EOF
[Unit]
Description=Afterclass test site: check on production every two minutes
[Timer]
OnBootSec=3min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
EOF
  systemctl --user daemon-reload
}

setup() { # root host, owner's email
  local root=${1:-} owner=${2:-} pw
  [[ "$root" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || fail "usage: testsite.sh setup <root host> <your email>   (a host like example.dev, lower case)"
  [[ "$owner" =~ ^[^[:space:],@]+@[^[:space:],@]+\.[^[:space:],@]+$ ]] || fail "usage: testsite.sh setup <root host> <your email>   (the one address the site may write to)"
  [ ! -f "$ENVF" ] || fail "$ENVF exists; this machine is already set up. Edit that file, or run destroy --yes to start over"
  # Before anything is written: the test site never takes one of production's names.
  ! prod_host "$root" || fail "$root is one of production's hosts or shares its domain; the test site takes a domain of its own"
  case "$CAMPUS_DOMAINS" in *" ${owner##*@} "*) ;; *) fail "$CAMPUS signs in with an address at one of:$CAMPUS_DOMAINS; give the one you will sign in with";; esac
  umask 077
  mkdir -p "$T/bin" "$T/run" "$T/data/redis" "$T/tunnel"
  chmod 700 "$T"
  [ "$0" -ef "$T/bin/testsite.sh" ] || cp "$0" "$T/bin/testsite.sh"
  pw=$(openssl rand -hex 24)
  # Mail: production's sender and its key, copied on this machine and never shown, so the owner has
  # nothing to paste. AFTERCLASS_MAIL_ONLY_TO is what keeps every other address out.
  cat > "$ENVF" << EOF
NODE_ENV=production
DATABASE_URL=postgresql://$DBUSER:$pw@127.0.0.1:$PG_PORT/$DB
REDIS_URL=redis://127.0.0.1:$REDIS_PORT
TRUST_PROXY=true
QUAD_DYNAMIC_COOLDOWN=1
QUAD_LOG_MAIL_TOKEN=0
AFTERCLASS_PLATFORM_HOST=$root
QUAD_TENANT_HOSTS=$CAMPUS=quad.$root
WEB_BASE_URL=https://quad.$root
QUAD_SITE_ADDRESS=:$EDGE_PORT
QUAD_EDGE_BIND=127.0.0.1
QUAD_API_UPSTREAM=127.0.0.1:$API_PORT
QUAD_WEB_UPSTREAM=127.0.0.1:$WEB_PORT
QUAD_EDGE_TRUSTED_PROXIES=127.0.0.1/32
AFTERCLASS_HASH_SECRET=$(openssl rand -hex 32)
AFTERCLASS_WEEK1_AT=
AFTERCLASS_GAMES_FILE=$T/games.json
AFTERCLASS_MAIL_ONLY_TO=$owner
AFTERCLASS_TEST_SITE=1
EMAIL_PROVIDER=resend
RESEND_API_KEY='$(setting "$Q/quad.env" RESEND_API_KEY)'
EMAIL_FROM='$(setting "$Q/quad.env" EMAIL_FROM)'
ACTEST_TUNNEL_ID=
ACTEST_ACCESS_TEAM=
ACTEST_ACCESS_AUD=
EOF
  # Every game that is built is on here, whatever the live lineup says: this is where they are tried.
  [ -f "$T/games.json" ] || printf '%s\n' '{"quad":{"enabled":true},"rps":{"enabled":true},"daily":{"enabled":true}}' > "$T/games.json"
  if [ ! -f "$T/data/pg/PG_VERSION" ]; then
    printf '%s' "$pw" > "$T/run/pw"
    "$B/initdb" -D "$T/data/pg" -U "$DBUSER" --pwfile="$T/run/pw" --auth-host=scram-sha-256 --auth-local=reject -E UTF8 > /dev/null
    rm -f "$T/run/pw"
    # A database for one person, on a disk production's commits are already waiting for: small, on
    # loopback, no archive, and a commit does not wait for the disk (a power cut can lose the last
    # moments of test data; it cannot corrupt it).
    cat >> "$T/data/pg/postgresql.conf" << EOF
listen_addresses = '127.0.0.1'
port = $PG_PORT
unix_socket_directories = ''
max_connections = 40
shared_buffers = 64MB
synchronous_commit = off
wal_level = minimal
max_wal_senders = 0
archive_mode = off
max_wal_size = 256MB
checkpoint_timeout = 15min
autovacuum_naptime = 5min
EOF
  fi
  ROOT=$root GAME_HOST="quad.$root"
  write_units
  guard
  say "set up for https://$root in $T. Next: take a tree, then build, then up"
}

# --- the tree and the build -------------------------------------------------------------------

lock() {
  mkdir -p "$T/run"
  exec 9> "$T/run/testsite.lock"
  flock -n 9 || fail "another testsite.sh command is running; nothing was changed"
}

take() { # commit
  local rev=${1:?testsite.sh take <commit>}
  [ -f "$T/app.in/package.json" ] || fail "no tree in $T/app.in; unpack one there first (see the top of this file)"
  mkdir -p "$APP" "$T/bin"
  echo "$rev" > "$T/app.in/REVISION"
  # What is excluded is built on this host; without the list --delete would remove node_modules.
  rsync -rlpt --delete -c --exclude node_modules --exclude .next --exclude .turbo --exclude dist \
    --exclude '*.tsbuildinfo' --exclude next-env.d.ts --exclude packages/db/src/generated "$T/app.in/" "$APP/"
  rm -rf "$T/app.in"
  cp "$APP/deploy/host/testsite.sh" "$T/bin/testsite.sh"
  # A tree from before this helper existed leaves the one that is here.
  [ ! -f "$APP/deploy/host/testsite-before-update.sh" ] || cp "$APP/deploy/host/testsite-before-update.sh" "$T/bin/"
  say "tree is at $rev. Next: testsite.sh build"
}

build() {
  [ -f "$APP/package.json" ] || fail "no tree at $APP; send one first (see the top of this file)"
  guard
  local mb new="$T/release.new"
  mb=$(free_mb)
  [ "$mb" -ge "$NEED_BUILD_MB" ] || fail "$mb MB of memory available; the build wants $NEED_BUILD_MB, and it shares that memory with production"
  [ "$(disk_free_percent)" -ge "$KEEP_FREE_PERCENT" ] || fail "$(disk_free_percent)% of the disk is free; the test site keeps $KEEP_FREE_PERCENT% clear for production"
  health "before the test site build"
  # No settings reach the build, as with a release. Lowest priority for the CPU and the disk.
  # The lock is not handed down: a helper the build leaves running must not keep it.
  # It runs in a session of its own, so the watcher can stop all of it when production needs the
  # machine, also before the site has ever been started.
  mkdir -p "$T/run"; rm -f "$T/run/stepped-aside"
  systemctl --user start actest-watch.timer 2> /dev/null || true
  setsid --wait bash "$0" _build 9>&- || fail "the build did not finish$(stepped_aside)"
  rm -f "$T/run/build.pid"
  health "after the test site build"
  rm -rf "$T/release.old"
  [ ! -d "$REL" ] || mv "$REL" "$T/release.old"
  mv "$new" "$REL"
  say "release is $(cat "$REL/REVISION")"
  if active actest-api; then up; else say "Next: testsite.sh up"; fi
}

# The build itself, as the leader of its own session (see build).
_build() {
  local new="$T/release.new"
  echo $$ > "$T/run/build.pid"
  ( cd "$APP"
    if ionice -c 3 true 2> /dev/null; then slow() { nice -n 19 ionice -c 3 "$@"; }; else slow() { nice -n 19 "$@"; }; fi
    slow pnpm install --frozen-lockfile
    slow pnpm exec turbo run build --filter=api --filter=web --concurrency=1
    rm -rf "$new"; mkdir -p "$new"
    slow pnpm --filter api deploy --prod "$new/api"
    cp apps/api/package.json "$new/api/"
    slow pnpm --filter @quad/db deploy "$new/db"
    cp -r apps/web/.next/standalone "$new/web"
    cp -r apps/web/.next/static "$new/web/apps/web/.next/"
    [ ! -d apps/web/public ] || cp -r apps/web/public "$new/web/apps/web/"
    cp deploy/Caddyfile "$new/Caddyfile"
    cp REVISION "$new/REVISION" 2> /dev/null || echo unknown > "$new/REVISION" )
}

# The session of a build that is still running, or nothing.
# A build and a demo are not units, so each leaves the id of its session here for the watcher.
running() { # build | demo
  local pid
  pid=$(cat "$T/run/$1.pid" 2> /dev/null) || return 1
  case "$pid" in '' | *[!0-9]*) return 1;; esac
  grep -qa "testsite.sh" "/proc/$pid/cmdline" 2> /dev/null && grep -qa "_$1" "/proc/$pid/cmdline" && echo "$pid"
}
stop_running() { # build | demo
  local pid
  pid=$(running "$1") || return 0
  kill -TERM -- "-$pid" 2> /dev/null || true
  sleep 5
  kill -KILL -- "-$pid" 2> /dev/null || true
}
stepped_aside() { [ ! -f "$T/run/stepped-aside" ] || echo ": stopped because $(cut -d' ' -f2- "$T/run/stepped-aside")"; }

# --- running it -------------------------------------------------------------------------------

wait_for() { # what command...
  local what=$1; shift
  for _ in $(seq 40); do if "$@" > /dev/null 2>&1; then return 0; fi; sleep 1; done
  fail "$what did not come up; see journalctl --user -u 'actest-*' -n 50"
}
edge_ready() { curl -s -m 3 -H "Host: $GAME_HOST" "http://127.0.0.1:$EDGE_PORT/readyz" | grep -q '"ready":true'; }
web_ready() {
  local code
  code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: $ROOT" "http://127.0.0.1:$EDGE_PORT/") || return 1
  [ "$code" -ge 200 ] && [ "$code" -lt 500 ]
}

up() {
  guard
  [ -f "$REL/api/dist/index.js" ] || fail "no release yet; run testsite.sh build"
  [ -f "$T/data/pg/PG_VERSION" ] || fail "no database files; run testsite.sh setup"
  # What lets Settings offer "Start over" (§6a). A site set up before the setting existed gets it here.
  grep -q '^AFTERCLASS_TEST_SITE=' "$ENVF" || echo 'AFTERCLASS_TEST_SITE=1' >> "$ENVF"
  local p
  # A port in use is fine only while the test site's own service for that port is the one running.
  for p in "$PG_PORT actest-postgres" "$REDIS_PORT actest-redis" "$API_PORT actest-api" "$WEB_PORT actest-web" "$EDGE_PORT actest-edge"; do
    port_free "${p% *}" || active "${p#* }" || fail "port ${p% *} is in use by something else"
  done
  health "before the test site starts"
  rm -f "$T/run/stepped-aside"
  systemctl --user enable -q --now actest-postgres actest-redis
  wait_for "the test Postgres" "$B/pg_isready" -q -h 127.0.0.1 -p "$PG_PORT"
  "$B/psql" "$(mine DATABASE_URL | sed "s|/$DB\$|/postgres|")" -Xq -tA -c "SELECT 1 FROM pg_database WHERE datname = '$DB'" | grep -q 1 ||
    "$B/psql" "$(mine DATABASE_URL | sed "s|/$DB\$|/postgres|")" -Xq -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB"
  ( cd "$REL/db" && DATABASE_URL="$(mine DATABASE_URL)" "$Q/bin/node" node_modules/prisma/build/index.js migrate deploy )
  # An empty database gets the campus and one canvas, so there is something to sign in to.
  psql_test \
    -c "INSERT INTO \"Tenant\" (id, slug, \"publicTitle\", status, \"updatedAt\") VALUES ('$CAMPUS_ID', '$CAMPUS', 'Rutgers Quad', 'active', now()) ON CONFLICT DO NOTHING" \
    -c "INSERT INTO \"Canvas\" (id, \"tenantId\", \"termLabel\", status, width, height, \"updatedAt\") VALUES ('test_canvas', '$CAMPUS_ID', 'TEST', 'active', 256, 256, now()) ON CONFLICT DO NOTHING"
  systemctl --user enable -q actest-api actest-web actest-edge actest-watch.timer
  systemctl --user restart actest-api actest-web actest-edge
  systemctl --user start actest-watch.timer
  wait_for "the test API" edge_ready
  wait_for "the test web app" web_ready
  health "after the test site started"
  say "up on this machine at http://127.0.0.1:$EDGE_PORT (Host: $ROOT), commit $(cat "$REL/REVISION")"
  if active actest-tunnel; then say "open at https://$ROOT, behind the sign-in wall"; else say "not reachable from outside until testsite.sh open"; fi
}

close_tunnel() {
  systemctl --user disable -q --now actest-tunnel 2> /dev/null || true
}

down() {
  close_tunnel
  # shellcheck disable=SC2086 # a list of unit names
  systemctl --user disable -q --now actest-watch.timer $SERVICES 2> /dev/null || true
  say "down; data is kept in $T/data"
}

status() {
  local u
  # shellcheck disable=SC2086
  for u in $SERVICES actest-tunnel actest-watch.timer; do echo "$u: $(systemctl --user is-active "$u" 2> /dev/null || true)"; done
  echo "host: ${ROOT:-not set up}"
  echo "commit: $(cat "$REL/REVISION" 2> /dev/null || echo none)"
  echo "test readyz: $(curl -s -m 3 -H "Host: $GAME_HOST" "http://127.0.0.1:$EDGE_PORT/readyz" || echo none)"
  [ ! -f "$T/run/stepped-aside" ] || echo "stepped aside: $(cat "$T/run/stepped-aside")"
  echo "disk: $(du -sh "$T" 2> /dev/null | cut -f1) used by the test site, $(disk_free_gb) GB ($(disk_free_percent)%) free"
  if prod_installed; then echo "production readyz: $(prod_ready && echo ok || echo FAILED)"; fi
}

# The timer: production not ready twice running, memory nearly gone, or the disk nearly full, and
# the test site stops itself and says why. It comes back only when someone runs `up`.
watch() {
  active actest-api || active actest-postgres || running build > /dev/null || running demo > /dev/null || exit 0
  local why=''
  if prod_installed && ! prod_ready; then
    if [ -f "$T/run/prod-miss" ]; then why="production did not answer /readyz twice in a row"; else touch "$T/run/prod-miss"; fi
  else rm -f "$T/run/prod-miss"; fi
  [ "$(free_mb)" -ge 200 ] || why="only $(free_mb) MB of memory was available"
  [ "$(disk_free_percent)" -ge 12 ] || why="only $(disk_free_percent)% of the disk was free"
  [ -n "$why" ] || exit 0
  echo "$(date -u +%FT%TZ) $why" > "$T/run/stepped-aside"
  stop_running build
  stop_running demo
  down
  rm -f "$T/run/prod-miss"
  echo "testsite: stepped aside: $why" >&2
}

make_admin() { # username
  local n
  n=$(psql_test -tA -c "WITH done AS (UPDATE \"Membership\" SET role = 'admin', \"updatedAt\" = now() WHERE \"userId\" IN (SELECT id FROM \"User\" WHERE \"handleKey\" = lower('$1')) RETURNING 1) SELECT count(*) FROM done")
  [ "$n" -ge 1 ] || fail "no test account is called $1; sign in on the test site and pick the name first"
}

staff() { # username
  local name=${1:-}
  [[ "$name" =~ ^[A-Za-z0-9_]{1,32}$ ]] || fail "usage: testsite.sh staff <username>"
  guard
  make_admin "$name"
  say "$name is an admin on the test site; sign out and in again to pick it up"
}

# Made-up players, so that the one person who may open the site meets a campus with something on in
# every room (scripts/demo-campus.mjs). They sign in like anyone, which takes a mailed token; the site
# itself writes to its owner only and never logs a token, and neither changes. A second API, on this
# machine's loopback for as long as this runs, has no mail provider at all, answers these players'
# addresses only, and writes their tokens to a file that is deleted with it.
# Whatever ended it: nothing it started is left, nor the log with the sign-ins.
demo_stop() {
  stop_running demo
  rm -f "$T/run/demo.pid" "$T/run/demo-api.log"
}
demo_ready() { curl -s -m 3 "http://127.0.0.1:$DEMO_PORT/readyz" | grep -q '"ready":true'; }
demo() { # [--friend username] [prompt files]
  local script="$APP/scripts/demo-campus.mjs" f
  local -a more=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --friend) [[ "${2:-}" =~ ^[A-Za-z0-9_]{1,32}$ ]] || fail "usage: testsite.sh demo [--friend <username>] [prompts.json ...]"; more+=(--friend "$2"); shift 2 ;;
      *) f=$1; [ -f "$f" ] || fail "no file $f"; more+=(--prompts "$(realpath "$f")"); shift ;;
    esac
  done
  guard
  [ -f "$script" ] || fail "the tree has no scripts/demo-campus.mjs; take a newer one"
  edge_ready || fail "the test site is not up; run testsite.sh up"
  port_free "$DEMO_PORT" || fail "port $DEMO_PORT is in use by something else"
  health "before the made-up players"
  # In a session of its own like the build, so the watcher can stop all of it: its API is no unit.
  rm -f "$T/run/stepped-aside"
  trap demo_stop EXIT
  setsid --wait bash "$0" _demo ${more[@]+"${more[@]}"} 9>&- ||
    fail "some of it did not go in$(stepped_aside) (see above); the rest is there, and running this again adds what is missing"
  demo_stop
  health "after the made-up players"
  say "the campus has made-up players on it. Every one signs in as demo-…; run this again for a new day's daily and a new week's hunt"
}
_demo() { # what demo passes on
  local script="$APP/scripts/demo-campus.mjs" log="$T/run/demo-api.log" emails api
  local -a run
  echo $$ > "$T/run/demo.pid"
  emails=$("$Q/bin/node" "$script" --emails)
  [ -n "$emails" ] || fail "scripts/demo-campus.mjs names no addresses"
  ( umask 077; : > "$log" )
  ( set -a
    # shellcheck source=/dev/null
    . "$ENVF"
    set +a
    unset RESEND_API_KEY EMAIL_API_KEY EMAIL_PROVIDER
    export HOST=127.0.0.1 PORT=$DEMO_PORT QUAD_LOG_MAIL_TOKEN=1 AFTERCLASS_MAIL_ONLY_TO="$emails"
    cd "$REL/api"
    exec nice -n 10 "$Q/bin/node" dist/index.js ) > "$log" 2>&1 &
  api=$!
  # shellcheck disable=SC2064 # this API, whatever the name holds later
  trap "kill $api 2> /dev/null || true; wait $api 2> /dev/null || true" EXIT
  wait_for "the API for the made-up players" demo_ready
  run=("$Q/bin/node" "$script" --api "http://127.0.0.1:$DEMO_PORT" --host "$ROOT" --log "$log")
  "${run[@]}" --staff-only > /dev/null
  make_admin frontdesk
  "${run[@]}" "$@"
}

# --- the tunnel and the wall ------------------------------------------------------------------

# cloudflared's account approval is kept out of ~/.cloudflared (production's, if it has one) by
# giving it a home of its own, and deleted as soon as the tunnel and its names exist.
CF_HOME="$T/tunnel/home"
cf() { HOME="$CF_HOME" TUNNEL_ORIGIN_CERT="$CF_HOME/.cloudflared/cert.pem" "$Q/bin/cloudflared" "$@"; }

tunnel_login() {
  guard
  [ ! -f "$T/tunnel/credentials.json" ] || fail "the tunnel already exists; nothing to approve"
  mkdir -p "$CF_HOME"; chmod 700 "$T/tunnel" "$CF_HOME"
  say "open the link below on any device, sign in to Cloudflare and pick the zone of $ROOT. This waits until you have."
  cf tunnel login
  [ -f "$CF_HOME/.cloudflared/cert.pem" ] || fail "no approval arrived"
  say "approved. Next: testsite.sh tunnel-create"
}

tunnel_create() {
  guard
  [ -f "$CF_HOME/.cloudflared/cert.pem" ] || fail "not approved yet; run testsite.sh tunnel-login"
  local id
  [ -f "$T/tunnel/credentials.json" ] || cf tunnel create --credentials-file "$T/tunnel/credentials.json" "$TUNNEL"
  id=$(sed -n 's/.*"TunnelID" *: *"\([0-9a-f-]*\)".*/\1/p' "$T/tunnel/credentials.json")
  [ -n "$id" ] || fail "the tunnel's credentials file names no tunnel"
  # Never --overwrite-dns: a name that already points somewhere is left alone and this fails.
  cf tunnel route dns "$id" "$ROOT"
  cf tunnel route dns "$id" "$GAME_HOST"
  sed -i "s|^ACTEST_TUNNEL_ID=.*|ACTEST_TUNNEL_ID=$id|" "$ENVF"
  rm -rf "$CF_HOME"
  say "tunnel $id serves $ROOT and $GAME_HOST once it is opened. The account approval is deleted from this machine;"
  say "you can also delete its token in the Cloudflare dashboard (My Profile, API Tokens, \"Cloudflare Tunnel API Token\")."
}

access() { # team aud
  local team=${1:-} aud=${2:-}
  [[ "$team" =~ ^[a-z0-9-]+$ ]] && [[ "$aud" =~ ^[0-9a-f]{64}$ ]] ||
    fail "usage: testsite.sh access <team> <aud tag>   (team: the name before .cloudflareaccess.com; aud tag: 64 hex characters from the Access application)"
  [ -f "$ENVF" ] || fail "run testsite.sh setup first"
  sed -i -e "s|^ACTEST_ACCESS_TEAM=.*|ACTEST_ACCESS_TEAM=$team|" -e "s|^ACTEST_ACCESS_AUD=.*|ACTEST_ACCESS_AUD=$aud|" "$ENVF"
  say "the tunnel will pass only requests that carry a sign-in from $team.cloudflareaccess.com for that application"
}

# True when a host answers a stranger with Cloudflare's sign-in, and with nothing of ours.
walled() { # host
  local head
  head=$(curl -s -m 10 -o /dev/null -D - "https://$1/" || true)
  printf '%s' "$head" | grep -qi '^HTTP/[0-9.]* 30[237]' && printf '%s' "$head" | grep -qi "^location: https://$(mine ACTEST_ACCESS_TEAM)\.cloudflareaccess\.com/"
}

open_tunnel() {
  guard
  local id team aud h
  id=$(mine ACTEST_TUNNEL_ID); team=$(mine ACTEST_ACCESS_TEAM); aud=$(mine ACTEST_ACCESS_AUD)
  [ -n "$id" ] && [ -f "$T/tunnel/credentials.json" ] || fail "no tunnel yet; run tunnel-login, then tunnel-create"
  [ -n "$team" ] && [ -n "$aud" ] || fail "no sign-in wall yet; create the Access application, then run testsite.sh access <team> <aud tag>"
  edge_ready || fail "the test site is not up; run testsite.sh up"
  # Every rule checks the sign-in itself (cloudflared validates the Access token before it passes a
  # request), so a wall that is removed or misnamed in the dashboard closes the site; it never opens it.
  { echo "tunnel: $id"
    echo "credentials-file: $T/tunnel/credentials.json"
    echo "ingress:"
    for h in "$ROOT" "$GAME_HOST"; do
      echo "  - hostname: $h"
      echo "    service: http://127.0.0.1:$EDGE_PORT"
      echo "    originRequest:"
      echo "      access:"
      echo "        required: true"
      echo "        teamName: $team"
      echo "        audTag:"
      echo "          - $aud"
    done
    echo "  - service: http_status:404"
  } > "$T/tunnel/config.yml"
  "$Q/bin/cloudflared" tunnel --config "$T/tunnel/config.yml" ingress validate > /dev/null || fail "cloudflared refuses the tunnel config"
  systemctl --user enable -q actest-tunnel
  systemctl --user restart actest-tunnel
  for _ in $(seq 30); do
    if walled "$ROOT" && walled "$GAME_HOST"; then
      say "open at https://$ROOT. A stranger gets Cloudflare's sign-in page; the tunnel checks the sign-in again itself."
      return 0
    fi
    sleep 4
  done
  close_tunnel
  fail "https://$ROOT or https://$GAME_HOST did not answer with the sign-in wall within two minutes, so the tunnel is stopped again. Check that the Access application covers both hosts, and that their DNS names exist."
}

destroy() {
  [ "${1:-}" = --yes ] || fail "this deletes the test site and its data. To go ahead: testsite.sh destroy --yes"
  down
  rm -f "$UNITS"/actest-*.service "$UNITS"/actest-*.timer
  systemctl --user daemon-reload
  case "$T" in "$HOME"/afterclass-test) rm -rf "$T";; esac
  say "gone. The tunnel, its DNS names and the Access application are still in the Cloudflare dashboard; delete them there."
}

case "${1:-}" in
  check | status | watch | _build) "$1" ;;
  _demo) shift; _demo "$@" ;;
  setup) lock; shift; setup "$@" ;;
  take) lock; take "${2:-}" ;;
  build | up | down) lock; "$1" ;;
  staff) staff "${2:-}" ;;
  demo) lock; shift; demo "$@" ;;
  tunnel-login) lock; tunnel_login ;;
  tunnel-create) lock; tunnel_create ;;
  access) lock; shift; access "$@" ;;
  open) lock; open_tunnel ;;
  close) lock; close_tunnel; say "closed: nothing outside this machine reaches the test site" ;;
  destroy) lock; destroy "${2:-}" ;;
  *) fail "usage: testsite.sh check | setup <root host> <your email> | take <commit> | build | up | status | staff <username> | demo [--friend <username>] [prompts.json ...] | tunnel-login | tunnel-create | access <team> <aud tag> | open | close | down | destroy --yes" ;;
esac

#!/usr/bin/env bash
# testsite.sh's refusals, its settings, the sign-in wall and stepping aside, against stand-ins:
# nothing here touches a real unit, port, database or tunnel. Needs Linux (flock, GNU coreutils).
#   bash deploy/host/testsite.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME="$T" LOG="$T/calls"
Q="$T/quad" S="$T/afterclass-test"
mkdir -p "$Q/bin" "$Q/env/bin" "$T/stub"

# Stand-ins. Each records its call in ~/calls; what they answer is set by small files in ~.
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$1"; chmod +x "$1"; }
stub "$T/stub/systemctl" 'echo "systemctl $*" >> "$LOG"
case " $* " in *" is-active "*) grep -qx -- "${*: -1}" "'"$T"'/active" 2> /dev/null ;; esac'
stub "$T/stub/curl" 'case "${*: -1}" in
  http://127.0.0.1:8088/readyz) cat "'"$T"'/prod" 2> /dev/null ;;
  http://127.0.0.1:8098/readyz) echo "{\"ready\":true}" ;;
  http://127.0.0.1:8098/) echo 200 ;;
  http://127.0.0.1:3033/readyz) echo "{\"ready\":true}" ;;
  https://*) echo "curl ${*: -1}" >> "$LOG"; cat "'"$T"'/wall" 2> /dev/null ;;
esac'
stub "$T/stub/df" 'echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/x 200000000 1 $(cat "'"$T"'/avail" 2> /dev/null || echo 100000000) 50% /"'
stub "$T/stub/ss" '[ ! -f "'"$T"'/busy" ] || echo LISTEN'
stub "$T/stub/nproc" 'echo 512'
stub "$T/stub/loginctl" 'echo yes'
stub "$T/stub/sleep" ':'
stub "$T/stub/pnpm" ':'
stub "$Q/bin/node" 'echo "node $*" >> "$LOG"
case "$*" in
  dist/index.js) echo "api on $HOST:$PORT for $AFTERCLASS_MAIL_ONLY_TO, tokens $QUAD_LOG_MAIL_TOKEN, provider ${EMAIL_PROVIDER:-none}, key ${RESEND_API_KEY:-none}${EMAIL_API_KEY:-}, database $DATABASE_URL" >> "$LOG"; ls -l ../../run/demo-api.log 2> /dev/null >> "$LOG"; [ ! -f "'"$T"'/hang" ] || exec /usr/bin/sleep 60 ;;
  *--emails) echo demo-one@rutgers.edu,demo-two@rutgers.edu ;;
  *--staff-only) echo frontdesk ;;
  *demo-campus.mjs*) [ ! -f "'"$T"'/hang" ] || exec /usr/bin/sleep 60; exit "$(cat "'"$T"'/demo" 2> /dev/null || echo 0)" ;;
esac'
stub "$Q/bin/caddy" ':'
stub "$Q/bin/cloudflared" 'echo "cloudflared $*" >> "$LOG"
case "$*" in
  "tunnel login") mkdir -p "$HOME/.cloudflared"; echo cert > "$HOME/.cloudflared/cert.pem" ;;
  "tunnel create"*) echo "{\"AccountTag\":\"a\",\"TunnelSecret\":\"s\",\"TunnelID\":\"0f0f0f0f-1111-2222-3333-444444444444\"}" > "$4" ;;
esac'
stub "$Q/env/bin/initdb" 'echo "initdb $*" >> "$LOG"; mkdir -p "$2"; echo 17 > "$2/PG_VERSION"; : > "$2/postgresql.conf"'
stub "$Q/env/bin/psql" 'echo "psql $*" >> "$LOG"; cat "'"$T"'/psql" 2> /dev/null || echo 1'
stub "$Q/env/bin/pg_isready" ':'
stub "$Q/env/bin/postgres" ':'
stub "$Q/env/bin/redis-server" ':'
export PATH="$T/stub:$PATH" # belt and braces: a real unit must be out of reach

run() { rc=0; bash "$here/testsite.sh" "$@" > "$T/out" 2>&1 || rc=$?; }
is() { # what got want
  [ "$2" = "$3" ] || { echo "FAIL $1: wanted $3, got $2"; cat "$T/out"; exit 1; }
  echo "ok   $1"
}
says() { grep -c -- "$1" "$T/out" || true; }
set_env() { sed -i "s|^$1=.*|$1=$2|" "$S/test.env"; }

# Production, as far as the script can see it: ready, with a platform host, a mail key, a secret,
# and the journal switch off as the test site has it (a switch the two share is not a shared secret).
echo '{"status":"ok","ready":true}' > "$T/prod"
printf '%s\n' AFTERCLASS_PLATFORM_HOST=live.example QUAD_TENANT_HOSTS=rutgers=quad.live.example \
  RESEND_API_KEY=re_live_mail "EMAIL_FROM='Afterclass <hello@live.example>'" \
  QUAD_LOG_MAIL_TOKEN=0 AFTERCLASS_HASH_SECRET=live-hash-secret DATABASE_URL=postgresql://q:pw@127.0.0.1:5432/quad > "$Q/quad.env"
cp "$Q/quad.env" "$T/quad.env.before"

run check
is "a machine with room passes the check" "$rc" 0
echo 20000000 > "$T/avail"
run check
is "a disk under 15% free stops it" "$(says 'STOP .*10% of the disk')" 1
rm "$T/avail"; : > "$T/prod"
run check
is "production not answering stops it" "$(says 'STOP .*production does not answer')" 1
echo '{"status":"ok","ready":true}' > "$T/prod"

run setup Not_A_Host owner@scarletmail.rutgers.edu
is "setup wants a real host name" "$rc" 1
run setup test.example not-an-address
is "and the one address it may write to" "$rc" 1
run setup live.example owner@scarletmail.rutgers.edu
is "and refuses production's own host" "$(says "one of production's hosts")" 1
run setup test.live.example owner@scarletmail.rutgers.edu
is "and a host under production's, where its cookie would follow" "$(says "shares its domain")" 1
run setup test.example owner@gmail.example
is "and an address the campus cannot sign in with" "$(says 'signs in with an address at one of')" 1
is "before it writes anything" "$(ls "$S" 2> /dev/null | grep -c 'test.env\|data' || true)" 0
run setup test.example owner@scarletmail.rutgers.edu
is "setup succeeds" "$rc" 0
is "the settings are private" "$(stat -c %a "$S/test.env")" 600
is "the database is its own, on its own port" "$(grep -c '^DATABASE_URL=postgresql://actest:[0-9a-f]*@127.0.0.1:5442/afterclass_test$' "$S/test.env")" 1
is "the game lives one name under the root" "$(grep -c '^QUAD_TENANT_HOSTS=rutgers=quad.test.example$' "$S/test.env")" 1
is "mail goes to the owner only" "$(grep -c '^AFTERCLASS_MAIL_ONLY_TO=owner@scarletmail.rutgers.edu$' "$S/test.env")" 1
is "and it knows it is a test site" "$(grep -c '^AFTERCLASS_TEST_SITE=1$' "$S/test.env")" 1
is "production's mail key is copied, not asked for" "$(grep -c "^RESEND_API_KEY='re_live_mail'$" "$S/test.env")" 1
is "no payment or text key is set" "$(grep -c 'STRIPE\|TELNYX' "$S/test.env" || true)" 0
is "the database keeps its password out of the command line" "$(grep -c 'initdb.*--pwfile=' "$LOG")" 1
is "and the password file is gone" "$(ls "$S/run" | grep -c '^pw$' || true)" 0
is "a commit does not wait for the disk" "$(grep -c '^synchronous_commit = off$' "$S/data/pg/postgresql.conf")" 1
is "nothing is archived" "$(grep -c '^archive_mode = off$' "$S/data/pg/postgresql.conf")" 1
is "seven units and a timer are written" "$(ls "$T/.config/systemd/user" | tr '\n' ' ')" "actest-api.service actest-edge.service actest-postgres.service actest-redis.service actest-tunnel.service actest-watch.service actest-watch.timer actest-web.service "
is "every service yields to production" "$(grep -l '^Nice=10$' "$T"/.config/systemd/user/actest-*.service | wc -l)" 6
is "and none is named like production's" "$(ls "$T/.config/systemd/user" | grep -c '^quad-' || true)" 0
run setup test.example owner@scarletmail.rutgers.edu
is "a second setup changes nothing" "$(says 'already set up')" 1

# The settings are refused when they could reach production, real money or real people.
refused() { # what key value message
  cp "$S/test.env" "$T/env.good"
  if grep -q "^$2=" "$S/test.env"; then set_env "$2" "$3"; else echo "$2=$3" >> "$S/test.env"; fi
  run up
  is "$1" "$(says "$4")" 1
  cp "$T/env.good" "$S/test.env"
}
refused "production's database is refused" DATABASE_URL postgresql://q:pw@127.0.0.1:5432/quad 'must be the test database'
refused "production's Redis is refused" REDIS_URL redis://127.0.0.1:6379 'REDIS_URL must be'
refused "a live Stripe key is refused" STRIPE_SECRET_KEY sk_live_abc 'live Stripe key'
refused "a restricted live Stripe key is refused" STRIPE_SECRET_KEY rk_live_abc 'live Stripe key'
refused "a text provider is refused" TELNYX_API_KEY KEY123 'sends no texts'
refused "a secret shared with production is refused" AFTERCLASS_HASH_SECRET live-hash-secret "has production's value"
refused "mail without a named recipient is refused" AFTERCLASS_MAIL_ONLY_TO '' 'names nobody'
refused "a recipient with no address in it is refused" AFTERCLASS_MAIL_ONLY_TO owner.example.edu 'names nobody'
cp "$S/test.env" "$T/env.good"; sed -i '/^RESEND_API_KEY=/d' "$S/test.env"; echo 'EMAIL_API_KEY=re_other' >> "$S/test.env"; set_env AFTERCLASS_MAIL_ONLY_TO ''
run up
is "and so is mail keyed the other way with no recipient" "$(says 'names nobody')" 1
cp "$T/env.good" "$S/test.env"
refused "an edge that sends the API to production is refused" QUAD_API_UPSTREAM 127.0.0.1:3001 'QUAD_API_UPSTREAM must be'
refused "an edge that sends pages to production is refused" QUAD_WEB_UPSTREAM 127.0.0.1:3002 'QUAD_WEB_UPSTREAM must be'
refused "sign-in links in the journal are refused" QUAD_LOG_MAIL_TOKEN 1 'writes sign-in links'
refused "an edge open to the network is refused" QUAD_EDGE_BIND 0.0.0.0 'only the tunnel reaches the edge'
refused "production's host is refused" AFTERCLASS_PLATFORM_HOST live.example 'QUAD_TENANT_HOSTS must be'
cp "$S/test.env" "$T/env.good"; set_env AFTERCLASS_PLATFORM_HOST sub.live.example; set_env QUAD_TENANT_HOSTS rutgers=quad.sub.live.example
run up
is "a host under production's domain is refused" "$(says 'shares its domain')" 1
cp "$T/env.good" "$S/test.env"

mkdir -p "$S/app"; : > "$S/app/package.json"; echo 20000000 > "$T/avail"
run build
is "a build is refused on a nearly full disk, every time" "$(says 'keeps 15% clear')" 1
rm "$T/avail"

# A build runs where the watcher can stop it, before the site has ever started.
stub "$T/stub/pnpm" 'exec /usr/bin/sleep 60'
bash "$here/testsite.sh" build > "$T/build.out" 2>&1 &
for _ in $(seq 50); do [ -f "$S/run/build.pid" ] && break; /usr/bin/sleep 0.1; done
pid=$(cat "$S/run/build.pid")
echo 20000000 > "$T/avail"
run watch
wait || true
is "the watcher stops a build when the disk runs short" "$(kill -0 "$pid" 2> /dev/null && echo running || echo stopped)" stopped
is "and the build says why" "$(grep -c 'stopped because only' "$T/build.out")" 1
is "with no release switched in" "$([ -d "$S/release" ] && echo yes || echo no)" no
rm "$T/avail" "$S/run/stepped-aside"; stub "$T/stub/pnpm" ':'

is "the test edge keeps an admin socket of its own" "$(grep -c "^Environment=CADDY_ADMIN=unix/$S/run/caddy-admin.sock$" "$T/.config/systemd/user/actest-edge.service")" 1

run up
is "up wants a release first" "$(says 'no release yet')" 1
mkdir -p "$S/release/api/dist" "$S/release/db"; : > "$S/release/api/dist/index.js"; echo abc123 > "$S/release/REVISION"
touch "$T/busy"
run up
is "a port someone else holds stops it" "$(says 'in use by something else')" 1
rm "$T/busy"; : > "$LOG"
sed -i '/^AFTERCLASS_TEST_SITE=/d' "$S/test.env" # as on a site set up before the setting existed
run up
is "up starts the test site" "$rc" 0
is "and tells an older site that it is one" "$(grep -c '^AFTERCLASS_TEST_SITE=1$' "$S/test.env")" 1
run up
is "once, however often it is started" "$(grep -c '^AFTERCLASS_TEST_SITE=' "$S/test.env")" 1
: > "$LOG"; run up
is "it migrates the test database" "$(grep -c 'node node_modules/prisma/build/index.js migrate deploy' "$LOG")" 1
is "and seeds the campus without overwriting" "$(grep -c 'psql .*ON CONFLICT DO NOTHING' "$LOG")" 1
is "the tunnel is not started by up" "$(grep -c 'systemctl --user \(enable\|start\|restart\).*actest-tunnel' "$LOG" || true)" 0
: > "$T/prod"
run up
is "up refuses while production is not ready" "$(says 'production readyz failed')" 1
echo '{"status":"ok","ready":true}' > "$T/prod"

# The tunnel and the wall.
run open
is "no tunnel, no opening" "$(says 'no tunnel yet')" 1
run tunnel-create
is "a tunnel needs the approval first" "$(says 'not approved yet')" 1
run tunnel-login
is "the approval is kept out of ~/.cloudflared" "$(ls "$T/.cloudflared" 2> /dev/null | wc -l) $(ls "$S/tunnel/home/.cloudflared")" "0 cert.pem"
run tunnel-create
is "the tunnel is created" "$rc" 0
is "its names are the root and the game" "$(grep -c 'cloudflared tunnel route dns 0f0f0f0f-1111-2222-3333-444444444444 \(quad\.\)\?test.example$' "$LOG")" 2
is "an existing DNS name is never overwritten" "$(grep -c 'overwrite' "$LOG" || true)" 0
is "the approval is deleted afterwards" "$(ls "$S/tunnel" | tr '\n' ' ')" "credentials.json "
run open
is "no wall, no opening" "$(says 'no sign-in wall yet')" 1
run access My_Team nothex
is "the wall's names are checked" "$rc" 1
aud=$(printf 'ab%.0s' $(seq 32))
run access my-team "$aud"
is "the wall is recorded" "$rc" 0

printf 'HTTP/2 200\r\ncontent-type: text/html\r\n\r\n' > "$T/wall"; : > "$LOG"
run open
is "a site that answers a stranger is closed again" "$rc" 1
is "by stopping the tunnel" "$(grep -c 'systemctl --user disable -q --now actest-tunnel' "$LOG")" 1
printf 'HTTP/2 302\r\nlocation: https://evil.example/cdn-cgi/access/login\r\n\r\n' > "$T/wall"
run open
is "a redirect to anywhere else is not the wall" "$rc" 1
printf 'HTTP/2 302\r\nlocation: https://my-team.cloudflareaccess.com/cdn-cgi/access/login/test.example\r\n\r\n' > "$T/wall"; : > "$LOG"
run open
is "behind the wall it opens" "$rc" 0
is "both hosts were tried as a stranger" "$(grep -c '^curl https://\(quad\.\)\?test.example/$' "$LOG")" 2
is "the tunnel checks the sign-in itself on both hosts" "$(grep -c 'required: true' "$S/tunnel/config.yml") $(grep -c "  - $aud" "$S/tunnel/config.yml")" "2 2"
is "and passes nothing else" "$(tail -1 "$S/tunnel/config.yml")" "  - service: http_status:404"

# Stepping aside.
echo actest-api > "$T/active"; : > "$LOG"
run watch
is "a healthy production leaves the test site alone" "$(grep -c disable "$LOG" || true)" 0
: > "$T/prod"
run watch
is "one missed check is not enough" "$(grep -c disable "$LOG" || true)" 0
run watch
is "two in a row and the test site stops itself" "$(grep -c 'disable -q --now actest-watch.timer actest-postgres actest-redis actest-api actest-web actest-edge' "$LOG")" 1
is "and says why" "$(grep -c 'did not answer /readyz twice' "$S/run/stepped-aside")" 1
echo '{"status":"ok","ready":true}' > "$T/prod"; echo 20000000 > "$T/avail"; rm "$S/run/stepped-aside"
run watch
is "a nearly full disk does the same" "$(grep -c 'of the disk was free' "$S/run/stepped-aside")" 1
rm "$T/avail"

echo 0 > "$T/psql"
run staff nobody_here
is "staff names an account that exists" "$(says 'no test account is called')" 1
run staff "x'; DROP"
is "and takes a plain username only" "$(says 'usage: testsite.sh staff')" 1

# Made-up players.
echo 1 > "$T/psql"
run demo
is "the made-up players need a tree that has them" "$(says 'has no scripts/demo-campus.mjs')" 1
mkdir -p "$S/app/scripts"; : > "$S/app/scripts/demo-campus.mjs"; echo '{}' > "$T/drafts.json"
run demo "$T/nothing-here.json"
is "and prompt files that exist" "$(says 'no file')" 1
run demo --friend "x'; DROP"
is "and a plain username for a friend" "$(says 'usage: testsite.sh demo')" 1
set_env DATABASE_URL postgresql://q:pw@127.0.0.1:5432/quad
run demo
is "they are never made in production's database" "$(says 'must be the test database')" 1
cp "$T/env.good" "$S/test.env"; : > "$LOG"
run demo --friend owner_1 "$T/drafts.json"
is "the made-up players go in" "$rc" 0
is "through an API that mails nobody, answers them only, and is on this machine" "$(grep -c '^api on 127.0.0.1:3033 for demo-one@rutgers.edu,demo-two@rutgers.edu, tokens 1, provider none, key none, database postgresql://actest:[0-9a-f]*@127.0.0.1:5442/afterclass_test$' "$LOG")" 1
is "whose log is private" "$(grep -c '^-rw------- .*demo-api.log$' "$LOG")" 1
is "and gone afterwards" "$(ls "$S/run" | grep -c demo-api || true)" 0
is "the desk is an admin before the rest runs" "$(grep -n "staff-only\|lower('frontdesk')\|--friend" "$LOG" | sed 's/.*\(staff-only\|frontdesk\|--friend\).*/\1/' | tr '\n' ' ')" "staff-only frontdesk --friend "
is "the prompts and the friend are passed on" "$(grep -c -- "--api http://127.0.0.1:3033 --host test.example --log $S/run/demo-api.log --friend owner_1 --prompts $T/drafts.json$" "$LOG")" 1
is "the site's own settings still log no token and write to its owner only" "$(grep -c '^QUAD_LOG_MAIL_TOKEN=0$\|^AFTERCLASS_MAIL_ONLY_TO=owner@scarletmail.rutgers.edu$' "$S/test.env")" 2
echo 1 > "$T/demo"
run demo
is "a run that did not finish says so" "$rc $(says 'did not go in')" "1 1"
is "and leaves no log of sign-ins either" "$(ls "$S/run" | grep -c demo-api || true)" 0
rm "$T/demo"

# Its API is no unit, so stopping the test site's units would leave it running: the watcher stops it itself.
: > "$LOG"; touch "$T/hang"
bash "$here/testsite.sh" demo > "$T/demo.out" 2>&1 &
for _ in $(seq 100); do grep -q -- "--log $S/run/demo-api.log$" "$LOG" && break; /usr/bin/sleep 0.1; done
pid=$(cat "$S/run/demo.pid")
is "a demo's API and script are one session" "$(pgrep -s "$pid" -c sleep)" 2
echo 20000000 > "$T/avail"
run watch
for _ in $(seq 20); do left=$(pgrep -s "$pid" -c || true); [ "$left" = 0 ] && break; /usr/bin/sleep 0.1; done
is "the watcher stops all of it when the disk runs short" "$left" 0
wait || true
is "and the demo says why" "$(grep -c 'did not go in: stopped because only' "$T/demo.out")" 1
is "with no log of sign-ins left" "$(ls "$S/run" | grep -c 'demo' || true)" 0
rm "$T/avail" "$T/hang" "$S/run/stepped-aside"

# A new tree brings its own scripts along; one from before the update step leaves the step in place.
tree() { mkdir -p "$S/app.in/deploy/host"; : > "$S/app.in/package.json"; cp "$here"/testsite.sh "$S/app.in/deploy/host/"; }
tree; echo 'echo new' > "$S/app.in/deploy/host/testsite-before-update.sh"; run take abc
is "take puts the update step beside the script" "$rc $(cat "$S/bin/testsite-before-update.sh")" "0 echo new"
tree; run take def
is "and a tree without it does not take it away" "$rc $(cat "$S/bin/testsite-before-update.sh")" "0 echo new"

run destroy
is "destroy asks to be sure" "$rc" 1
is "and has deleted nothing" "$(ls "$S/test.env" | wc -l)" 1
run destroy --yes
is "destroy --yes removes the test site" "$(ls "$T" | grep -c afterclass-test || true)" 0
is "and its units" "$(ls "$T/.config/systemd/user" | wc -l)" 0

is "production's settings were never written" "$(cmp -s "$Q/quad.env" "$T/quad.env.before" && echo same)" same
is "and none of production's units was ever named" "$(grep -c 'quad-' "$LOG" "$T/out" | awk -F: '{ n += $2 } END { print n }')" 0
echo "testsite.test.sh: all passed"

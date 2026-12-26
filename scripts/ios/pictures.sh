#!/usr/bin/env bash
# Afterclass — pictures of the iPhone app itself, on a Mac (docs/IOS.md §4). It runs the real site and
# API with the look check's made-up players, builds the app for the simulator pointed at them, and
# photographs each screen: the ones drawn in Swift and the ones that are still the site's page.
#
#   bash scripts/ios/pictures.sh <folder for the pictures>
#
# It needs Xcode, a LOCAL Postgres and Redis, the dependencies installed, and the hostnames in
# /etc/hosts (afterclass.localhost quad.afterclass.localhost rutgers.localhost). It asks for sudo once,
# to answer https on port 443. It writes apps/ios/Config/Local.xcconfig, so it refuses to run over one.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$(mkdir -p "${1:?where the pictures go}" && cd "$1" && pwd)"
WORK="$(mktemp -d)"
PG="${LOOK_PG:-postgresql://quad:quad@127.0.0.1:5432}"
case "$PG" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing to run: LOOK_PG is not a local database server." >&2; exit 2 ;;
esac
LOCAL="$ROOT/apps/ios/Config/Local.xcconfig"
[ -e "$LOCAL" ] && { echo "Refusing to run: $LOCAL is somebody's own setup." >&2; exit 2; }

cd "$ROOT"
PIDS=()
EDGE=""
stop() {
  for pid in "${PIDS[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; done
  [ -n "$EDGE" ] && sudo kill "$EDGE" 2>/dev/null || true
  rm -f "$LOCAL"
  mkdir -p "$OUT/logs" && cp "$WORK"/*.log "$OUT/logs/" 2>/dev/null || true
}
trap stop EXIT

# ---- The app and the site are built side by side -------------------------------------------------------
echo "AFTERCLASS_ROOT_HOST = afterclass.localhost" > "$LOCAL"
# A debug build, for the launch line the pictures are asked for on (Rehearsal.swift), with a release's speed: the room
# and the world are painted in numbers, and unoptimized they come up many times slower than a player ever sees.
xcodebuild -project apps/ios/Afterclass.xcodeproj -scheme Afterclass -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -configuration Debug -derivedDataPath "$WORK/app" SWIFT_OPTIMIZATION_LEVEL=-O CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build > "$WORK/xcode.log" 2>&1 &
APP_BUILD=$!

export DATABASE_URL="$PG/ios_pictures" REDIS_URL="${LOOK_REDIS:-redis://127.0.0.1:6379}/13"
export QUAD_TENANT_HOSTS=rutgers=quad.afterclass.localhost AFTERCLASS_PLATFORM_HOST=afterclass.localhost QUAD_COOKIE_INSECURE=1
export API_PROXY_ORIGIN=http://127.0.0.1:3131 AFTERCLASS_GAMES_FILE="$ROOT/scripts/e2e-games.json" PUSH_DEV_LOG=1
pnpm exec turbo run build --filter=api --filter=web > "$WORK/site-build.log" 2>&1 || { tail -n 40 "$WORK/site-build.log"; exit 1; }
psql "$PG/postgres" -v ON_ERROR_STOP=1 -q -c 'DROP DATABASE IF EXISTS ios_pictures WITH (FORCE)' -c 'CREATE DATABASE ios_pictures'
redis-cli -u "$REDIS_URL" flushdb > /dev/null
pnpm --filter @quad/db run db:migrate:deploy > "$WORK/migrate.log" 2>&1 || { tail -n 40 "$WORK/migrate.log"; exit 1; }
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "INSERT INTO \"Tenant\"(id,slug,\"publicTitle\",status,\"updatedAt\") VALUES ('ten_rutgers','rutgers','Rutgers Quad','active',now()) ON CONFLICT (id) DO NOTHING;"

# ---- A certificate for this run alone ------------------------------------------------------------------
(
  cd "$WORK"
  # Its own settings, not the machine's: macOS's defaults add lines of their own, and a line that stands twice spoils the certificate.
  printf '[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\n' > req.cnf
  openssl req -config req.cnf -extensions ca -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -keyout ca.key -out ca.pem -subj '/CN=Afterclass pictures'
  openssl req -config req.cnf -newkey rsa:2048 -nodes -keyout edge.key -out edge.csr -subj '/CN=afterclass.localhost'
  printf 'subjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\nsubjectAltName=DNS:afterclass.localhost,DNS:quad.afterclass.localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > ext
  openssl x509 -req -in edge.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -sha256 -extfile ext -out edge.pem
  openssl verify -purpose sslserver -CAfile ca.pem edge.pem
) > "$WORK/cert.log" 2>&1 || { cat "$WORK/cert.log"; exit 1; }

# ---- The stack -----------------------------------------------------------------------------------------
(cd apps/api && PORT=3131 TRUST_PROXY=loopback exec node dist/index.js > "$WORK/api.log" 2>&1 < /dev/null) &
PIDS+=($!)
(cd apps/web && exec node node_modules/next/dist/bin/next start -p 3132 > "$WORK/web.log" 2>&1 < /dev/null) &
PIDS+=($!)
EDGE_PORT=3133 EDGE_API=http://127.0.0.1:3131 EDGE_WEB=http://127.0.0.1:3132 node scripts/dev-edge.mjs > "$WORK/edge.log" 2>&1 < /dev/null &
PIDS+=($!)
sudo env EDGE_PORT=443 EDGE_API=http://127.0.0.1:3131 EDGE_WEB=http://127.0.0.1:3132 EDGE_CERT="$WORK/edge.pem" EDGE_KEY="$WORK/edge.key" EDGE_VERBOSE=1 \
  "$(command -v node)" scripts/dev-edge.mjs > "$WORK/edge-tls.log" 2>&1 < /dev/null &
EDGE=$!
for i in $(seq 1 90); do
  if curl -fsSk https://afterclass.localhost/ > /dev/null 2> "$WORK/try.log" && curl -fsS http://127.0.0.1:3131/readyz > /dev/null 2>> "$WORK/try.log"; then break; fi
  [ "$i" = 90 ] && { echo "the stack did not come up" >&2; tail -n 30 "$WORK"/{try,api,web,edge-tls}.log >&2; exit 1; }
  sleep 1
done

# Trusted, not just answering: an app that does not trust the server shows "No signal" on every screen.
NODE_EXTRA_CA_CERTS="$WORK/ca.pem" node -e "
  require('https').get('https://afterclass.localhost/', (res) => { console.log('https: ' + res.statusCode); process.exit(0); }).on('error', (e) => { console.error('https: ' + e.message); process.exit(1); });"

# ---- The phone -----------------------------------------------------------------------------------------
wait "$APP_BUILD" || { grep -E 'error:|warning: unre|FAILED' "$WORK/xcode.log" | sort -u | head -n 60; exit 1; }
# A common phone for every screen; the smallest and the largest for the room's world, which fills the glass.
PHONES="$(xcrun simctl list devices available -j | node -e "
  const all = Object.entries(JSON.parse(require('fs').readFileSync(0)).devices).filter(([os]) => os.includes('iOS')).sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true })).flatMap(([, d]) => d);
  const first = (...names) => names.map((name) => all.find((d) => name.test(d.name))).find(Boolean);
  const picks = [first(/^iPhone \d+$/, /^iPhone/), first(/^iPhone SE/, /^iPhone.*mini$/, /^iPhone \d+e$/), first(/Pro Max$/, /Plus$/)].filter(Boolean);
  console.error('phones: ' + picks.map((d) => d.name).join(', ')); console.log(picks.map((d) => d.udid).join(' '));")"
for phone in $PHONES; do
  xcrun simctl bootstatus "$phone" -b >> "$WORK/boot.log" 2>&1
  xcrun simctl keychain "$phone" add-root-cert "$WORK/ca.pem"
  xcrun simctl status_bar "$phone" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  xcrun simctl install "$phone" "$WORK/app/Build/Products/Debug-iphonesimulator/Afterclass.app"
done
PHONES="$PHONES" OUT="$OUT" E2E_URL=http://afterclass.localhost:3133 E2E_API_LOG="$WORK/api.log" EDGE_LOG="$WORK/edge-tls.log" node scripts/ios/pictures.mjs

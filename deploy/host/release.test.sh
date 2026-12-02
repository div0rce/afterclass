#!/usr/bin/env bash
# release.sh's switch, switch-back, lock and upload, against stand-in services: nothing here touches
# a real unit, port or database. Needs Linux (flock, GNU coreutils).  bash deploy/host/release.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME="$T"
Q="$T/quad"
mkdir -p "$Q/bin" "$Q/run" "$T/stub"
for r in a b; do
  mkdir -p "$Q/releases/$r/api/dist" "$Q/releases/$r/web/apps/web"
  echo "$r" > "$Q/releases/$r/api/dist/index.js"; echo "$r" > "$Q/releases/$r/Caddyfile"
  : > "$Q/releases/$r/web/apps/web/server.js"
done
cp -al "$Q/releases/a" "$Q/releases/web-only" # shares its api files with a, as a web-only release does
ln -s "$Q/releases/a" "$Q/current"
printf 'QUAD_TENANT_HOSTS=t=test.localhost\nQUAD_SITE_ADDRESS=:8088\n' > "$Q/quad.env"

# Stand-ins, first on PATH because release.sh puts node's directory there: systemctl records its
# call and fails for the unit named in ~/break; curl answers the status in ~/code; sleep is instant.
printf '#!/usr/bin/env bash\necho "$*" >> "$HOME/calls"\n[ "${*: -1}" != "$(cat "$HOME/break" 2>/dev/null)" ]\n' > "$T/stub/systemctl"
printf '#!/usr/bin/env bash\ncat "$HOME/code"\n' > "$T/stub/curl"
printf '#!/bin/sh\n' > "$T/stub/sleep"
cp "$T/stub/sleep" "$T/stub/node"
chmod +x "$T/stub/"*
ln -s "$T/stub/node" "$Q/bin/node"
export PATH="$T/stub:$PATH" # belt and braces: a real unit must be out of reach

run() { rc=0; bash "$here/release.sh" "$@" > "$T/out" 2>&1 || rc=$?; }
live() { basename "$(readlink -f "$Q/current")"; }
before() { basename "$(cat "$Q/run/previous-release")"; }
is() { # what got want
  [ "$2" = "$3" ] || { echo "FAIL $1: wanted $3, got $2"; cat "$T/out"; exit 1; }
  echo "ok   $1"
}

echo 200 > "$T/code"
run switch "$Q/releases/b"
is "a switch moves current" "$(live)" b
is "and remembers the release before it" "$(before)" a
is "and restarts the API when its files differ" "$(grep -c 'restart quad-api' "$T/calls")" 1
run rollback
is "rollback returns to the release before" "$(live)" a

: > "$T/calls"
run switch "$Q/releases/web-only"
is "a web-only release leaves the API and the edge alone" "$(cat "$T/calls")" "--user restart quad-web"
run switch "$Q/releases/a"

echo quad-web > "$T/break"
run switch "$Q/releases/b"
is "a unit that will not restart fails the switch" "$rc" 1
is "and current goes back" "$(live)" a
is "and the rollback target is left alone" "$(before)" web-only
rm "$T/break"

echo 502 > "$T/code"
run switch "$Q/releases/b"
is "an edge that does not answer fails the switch" "$rc" 1
is "and current goes back" "$(live)" a
echo 200 > "$T/code"

(
  flock 9
  run switch "$Q/releases/b"
  is "a second release is refused while one runs" "$rc" 1
) 9> "$Q/run/release.lock"
is "and changes nothing" "$(live)" a

# The upload: a tree on stdin replaces ~/quad/app.new, then its own release.sh takes over.
mkdir -p "$T/tree/deploy/host" "$Q/app.new/node_modules" "$Q/app.new/gone"
printf '#!/usr/bin/env bash\necho "build $* locked=$QUAD_RELEASE_LOCKED" > "$HOME/built"\n' > "$T/tree/deploy/host/release.sh"
: > "$T/tree/kept.txt"; : > "$Q/app.new/node_modules/dep"; : > "$Q/app.new/gone/old.txt"
tar -czf "$T/tree.tgz" -C "$T/tree" .
run ship abc123 web --stage < "$T/tree.tgz"
is "ship hands over to the shipped tree, under the lock" "$(cat "$T/built")" "build web --stage locked=1"
is "and records the commit" "$(cat "$Q/app.new/REVISION")" abc123
is "and drops what the tree no longer has" "$(ls "$Q/app.new")" "$(printf 'REVISION\ndeploy\nkept.txt\nnode_modules')"
is "and keeps the host's node_modules" "$(ls "$Q/app.new/node_modules")" dep
echo "release.test.sh: all passed"

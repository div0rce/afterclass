#!/usr/bin/env bash
# Runs on the desktop after `testsite.sh take` and before `testsite.sh build`. Test site only.
# Saves the test database, then makes its list of applied migrations match the tree when a migration
# was only renumbered (same file, new folder name). Stops, changing nothing, on anything it can't prove.
set -euo pipefail
umask 077
T="${T:-$HOME/afterclass-test}" B="${B:-$HOME/quad/env/bin}" PORT="${PORT:-5442}" DB="${DB:-afterclass_test}"
M="$T/app/packages/db/prisma/migrations"
fail() { echo "STOP $*" >&2; exit 1; }
URL=$( . "$T/test.env"; printf %s "$DATABASE_URL" )
case "$URL" in *"@127.0.0.1:$PORT/$DB") ;; *) fail "not the test database";; esac
[ -d "$M" ] || fail "no migrations in the tree"
sql() { "$B/psql" "$URL" -Xq -tA -F ' ' -v ON_ERROR_STOP=1 "$@"; }

# testsite.sh's own lock: never beside a build, or beside another run of this.
mkdir -p "$T/dumps" "$T/run"
exec 9> "$T/run/testsite.lock"
flock -n 9 || fail "another testsite.sh command is running; nothing was changed"
out="$T/dumps/$(date -u +%Y%m%dT%H%M%SZ)-$(cut -c1-12 "$T/release/REVISION" 2> /dev/null || echo none).dump"
trap 'rm -f "$out.part"' EXIT
"$B/pg_dump" -Fc -f "$out.part" "$URL"
# Reads the whole copy, its data included; the list alone would pass a copy whose data is damaged.
held=$("$B/pg_restore" -f - "$out.part" 2> /dev/null | grep -c '^COPY public._prisma_migrations ') || fail "the copy does not read back"
[ "$held" = 1 ] || fail "the copy does not read back"
mv "$out.part" "$out"
echo "saved $out ($(du -h "$out" | cut -f1))"
# Names start with the time, so they sort by age: the newest ten stay.
find "$T/dumps" -maxdepth 1 -name '20*Z-*.dump' | sort | head -n -10 | while read -r old; do rm -f "$old"; done

[ "$(sql -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL')" = 0 ] || fail "a migration is half applied"
applied=$(sql -c 'SELECT migration_name, checksum FROM _prisma_migrations WHERE rolled_back_at IS NULL ORDER BY migration_name')
sum() { sha256sum "$M/$1/migration.sql" | cut -d' ' -f1; }
declare -A have=(); while read -r n _; do have[$n]=1; done <<< "$applied"
updates="" stop=""
while read -r name check; do
  if [ -f "$M/$name/migration.sql" ]; then
    [ "$(sum "$name")" = "$check" ] || stop+="changed since it was applied: $name"$'\n'
    continue
  fi
  to=""
  for d in "$M"/*/; do
    d=$(basename "$d")
    [ -n "${have[$d]:-}" ] || [ "$(sum "$d")" != "$check" ] || to+="$d "
  done
  to=${to% }
  if [[ "$to" =~ ^[0-9]{14}_[a-z0-9_]+$ ]]; then
    echo "renumbered: $name -> $to"
    have[$to]=1 # one folder stands for one applied migration
    updates+="UPDATE _prisma_migrations SET migration_name = '$to' WHERE migration_name = '$name' AND checksum = '$check';"
  else
    stop+="applied here but not in this tree: $name"$'\n'
  fi
done <<< "$applied"
[ -z "$stop" ] || fail "$stop"
[ -z "$updates" ] || sql -1 -c "$updates"
echo "new migrations:"; for d in "$M"/*/; do d=$(basename "$d"); [ "$(sql -c "SELECT count(*) FROM _prisma_migrations WHERE migration_name = '$d'")" != 0 ] || echo "  $d"; done
echo "ready to build"

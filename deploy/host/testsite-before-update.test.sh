#!/usr/bin/env bash
# testsite-before-update.sh against a throwaway Postgres of its own: the copy, a renumbered
# migration, and every case where it must stop with nothing changed. Needs Postgres's programs
# (PG_BIN, or the newest under /usr/lib/postgresql) and a user that is not root.
#   bash deploy/host/testsite-before-update.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
B=${PG_BIN:-$(find /usr/lib/postgresql -maxdepth 2 -name bin | sort -V | tail -1)}
T=$(mktemp -d); PORT=${TEST_PG_PORT:-5497}
trap '"$B/pg_ctl" -D "$T/pg" -m immediate stop > /dev/null 2>&1 || true; rm -rf "$T"' EXIT
"$B/initdb" -D "$T/pg" -U postgres -A trust > /dev/null
"$B/pg_ctl" -D "$T/pg" -o "-p $PORT -k $T -c listen_addresses=127.0.0.1" -l "$T/pg.log" -w start > /dev/null
U="postgresql://postgres@127.0.0.1:$PORT/afterclass_test"
"$B/createdb" -h 127.0.0.1 -p "$PORT" -U postgres afterclass_test

M="$T/app/packages/db/prisma/migrations"
mkdir -p "$T/release"; echo abcdef0123456789 > "$T/release/REVISION"
echo "DATABASE_URL=$U" > "$T/test.env"
sql() { "$B/psql" "$U" -Xqt -A -v ON_ERROR_STOP=1 -c "$1"; }
add() { mkdir -p "$M/$1"; echo "$2" > "$M/$1/migration.sql"; }
applied() { sql "INSERT INTO _prisma_migrations VALUES ('$1', '$(sha256sum "$M/$1/migration.sql" | cut -d' ' -f1)', now(), NULL)"; }
sql 'CREATE TABLE _prisma_migrations (migration_name text, checksum text, finished_at timestamptz, rolled_back_at timestamptz)'
# Enough data that the copy is longer than a pipe holds.
sql "CREATE TABLE filler AS SELECT md5(i::text) FROM generate_series(1, 20000) i"
add 20270101090000_first 'SELECT 1;'; applied 20270101090000_first
add 20270102090000_second 'SELECT 2;'; applied 20270102090000_second

is() { [ "$2" = "$3" ] || { echo "FAIL $1: got '$2', wanted '$3'" >&2; cat "$T/out" >&2; exit 1; }; echo "ok $1"; }
run() { rc=0; T="$T" B="$B" PORT="$PORT" bash "$here/testsite-before-update.sh" > "$T/out" 2>&1 || rc=$?; }
names() { sql 'SELECT string_agg(migration_name, $$ $$ ORDER BY migration_name) FROM _prisma_migrations'; }
says() { grep -c -- "$1" "$T/out" || true; }
dumps() { find "$T/dumps" -name '*.dump' | wc -l; }

run
is "a tree that matches is ready to build" "$rc $(says '^ready to build$')" "0 1"
one=$(find "$T/dumps" -name '*-abcdef012345.dump')
is "the copy holds the data" "$("$B/pg_restore" -a -f - "$one" | grep -c '_second')" 1
is "and only its owner can read it" "$(stat -c %a "$one")" 600

mv "$M/20270102090000_second" "$M/20270109090000_second"; add 20270110090000_third 'SELECT 3;'
run
is "a renumbered migration is followed" "$rc $(names)" "0 20270101090000_first 20270109090000_second"
is "and only the new one is listed as new" "$(sed -n '/^new migrations:/,/^ready/p' "$T/out" | grep -c '^  ') $(says '^  20270110090000_third$')" "1 1"

echo 'SELECT 9;' > "$M/20270109090000_second/migration.sql"; before=$(names); run
is "a migration edited after it was applied stops it" "$rc $(says 'changed since it was applied: 20270109090000_second')" "1 1"
rm -r "$M/20270109090000_second"; add 20270111090000_first_again 'SELECT 1;'; run
is "one that is gone from the tree stops it" "$rc $(says 'not in this tree: 20270109090000_second')" "1 1"
mv "$M/20270101090000_first" "$M/20270112090000_first"; run
is "two folders with the same text are not guessed between" "$rc $(says 'not in this tree: 20270101090000_first')" "1 1"
rm -r "$M/20270111090000_first_again"; sql "INSERT INTO _prisma_migrations SELECT '20270103090000_twin', checksum, now(), NULL FROM _prisma_migrations WHERE migration_name = '20270101090000_first'"; run
is "two applied migrations never share one folder" "$rc $(says 'not in this tree: 20270103090000_twin') $(says 'not in this tree: 20270101090000_first')" "1 1 0"
sql "DELETE FROM _prisma_migrations WHERE migration_name = '20270103090000_twin'"
is "and no stop changed the list" "$(names)" "$before"
sql "UPDATE _prisma_migrations SET finished_at = NULL WHERE migration_name = '20270101090000_first'"; run
is "a half applied migration stops it" "$rc $(says 'half applied')" "1 1"

for n in $(seq 10 21); do touch "$T/dumps/20200101T0000${n}Z-old.dump"; done
run
is "ten copies are kept" "$(dumps)" 10
is "and the newest is one of them" "$(find "$T/dumps" -name '20[0-9]*-abcdef012345.dump' | sort | tail -1 | xargs -r test -s && echo yes)" yes

# A pg_dump whose file is damaged in the middle: its list still reads, its data does not.
mkdir "$T/bad"; for p in psql pg_restore; do ln -s "$B/$p" "$T/bad/$p"; done
printf '#!/usr/bin/env bash\n"%s/pg_dump" "$@"\nf=$3; printf "%%0400d" 0 | dd of="$f" bs=1 seek=$(($(stat -c %%s "$f") / 2)) conv=notrunc 2> /dev/null\n' "$B" > "$T/bad/pg_dump"; chmod +x "$T/bad/pg_dump"
n=$(dumps); real=$B; B="$T/bad"; run; B=$real
is "a copy with damaged data is not kept" "$rc $(says 'does not read back') $(dumps) $(find "$T/dumps" -name '*.part' | wc -l)" "1 1 $n 0"

n=$(dumps); exec 8> "$T/run/testsite.lock"; flock 8; run; exec 8>&-
is "it waits its turn behind another command" "$rc $(says 'another testsite.sh command') $(dumps)" "1 1 $n"

n=$(dumps); sed -i "s/$PORT/5432/" "$T/test.env"; run
is "any other database is refused before a copy is made" "$rc $(says 'not the test database') $(dumps)" "1 1 $n"
echo "testsite-before-update.test.sh: all passed"

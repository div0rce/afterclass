#!/usr/bin/env bash
# Weekly: restore the newest nightly dump into a scratch database (quad_restore_check), check that it
# has the same tables as live (less any a migration newer than the dump added) and no table holds more rows than live does now (live may have grown
# since the dump), then drop the scratch database. Any failure exits non-zero and mails the operator
# through healthcheck.sh's alert. restore-check.test.sh covers it against stand-ins.
set -euo pipefail
Q="$HOME/quad"
set -a; . "$Q/quad.env"; set +a
B="$Q/env/bin" DB=quad_restore_check
base=${DATABASE_URL%%\?*}
scratch="${base%/*}/$DB${DATABASE_URL#"$base"}" # the live URL with the database name swapped

# The mail names only what failed; paths and table names go to the journal
# (journalctl --user -u quad-restore-check).
fail() { # mail text
  trap - ERR
  echo "restore-check: $1" >&2
  "$Q/bin/healthcheck.sh" alert "Backup restore check FAILED" "$1 Checked at $(date). Details are in the restore check's journal."
  exit 1
}
trap 'fail "The check stopped at line $LINENO of restore-check.sh."' ERR
trap '"$B/psql" "$DATABASE_URL" -Xqc "DROP DATABASE IF EXISTS $DB" || echo "restore-check: could not drop $DB" >&2' EXIT

dump=$(ls -1 "$Q"/backups/quad-*.dump 2>/dev/null | tail -1 || true)
[ -n "$dump" ] || fail "There is no dump to restore."
echo "restore-check: restoring $dump"
[ -n "$(find "$dump" -mmin -2880)" ] || fail "The newest dump is more than two days old: the nightly backup is not running."

"$B/psql" "$DATABASE_URL" -Xq -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
"$B/pg_restore" --no-owner --no-acl --exit-on-error -d "$scratch" "$dump"

# "schema.table|rows" for every table, counted exactly.
counts() {
  "$B/psql" "$1" -XAtq -v ON_ERROR_STOP=1 -c "SELECT table_schema || '.' || table_name || '|' ||
      (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
    FROM information_schema.tables
    WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY 1"
}
live=$(counts "$DATABASE_URL")
got=$(counts "$scratch")
# A dump taken before a migration (the deploy takes one just before migrating) lacks the tables that
# migration added. That is not a broken backup: a table live has and the dump lacks fails only when
# the dump has every migration live has.
migrations() { "$B/psql" "$1" -XAtq -v ON_ERROR_STOP=1 -c "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1"; }
# Plain assignments, so a failed query (a dump with no _prisma_migrations) stops the check rather than
# reading as "every migration is newer" and excusing every missing table.
live_migrations=$(migrations "$DATABASE_URL")
dump_migrations=$(migrations "$scratch")
newer=$(comm -23 <(echo "$live_migrations") <(echo "$dump_migrations"))
# ponytail: a table that live has legitimately shrunk since the dump (expired tokens deleted) reads
# as a mismatch; the journal names it. The timer runs an hour after the nightly dump to keep that rare.
diffs=$(awk -F'|' 'NR == FNR { live[$1] = $2; next }
  !($1 in live) { print $1 " is in the dump but not live"; next }
  { seen[$1] = 1; if ($2 + 0 > live[$1] + 0) print $1 ": " $2 " rows restored, " live[$1] " live" }
  END { for (t in live) if (!(t in seen)) print t " is live but not in the dump" }' <(echo "$live") <(echo "$got"))
if [ -n "$newer" ]; then
  echo "restore-check: the dump predates $(echo "$newer" | wc -l | tr -d ' ') migration(s) live has: $(echo $newer); tables those added are not expected in it" >&2
  diffs=$(echo "$diffs" | grep -v ' is live but not in the dump$' || true)
fi
if [ -n "$diffs" ]; then
  echo "$diffs" >&2
  fail "The restored dump does not match live: $(echo "$diffs" | wc -l | tr -d ' ') table(s) differ."
fi
echo "restore-check ok: $(echo "$got" | wc -l | tr -d ' ') tables restored from $dump; no table has more rows than live"

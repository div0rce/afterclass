#!/usr/bin/env bash
# restore-check.sh and healthcheck.sh's alert mode, against stand-ins: nothing here touches a real
# database or sends mail.  bash deploy/host/restore-check.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME="$T"
Q="$T/quad"
mkdir -p "$Q/bin" "$Q/env/bin" "$Q/backups" "$T/stub"
printf 'DATABASE_URL=postgresql://quad@127.0.0.1:5432/quad?sslmode=disable\n' > "$Q/quad.env"

# psql answers the counts in ~/live or ~/got by the database it is pointed at; pg_restore exits with
# ~/restore-rc; healthcheck.sh records the alert. Every call goes to ~/calls.
cat > "$Q/env/bin/psql" <<'EOF'
#!/usr/bin/env bash
echo "psql $*" >> "$HOME/calls"
case "$*" in
  *_prisma_migrations*) case "$1" in *quad_restore_check*) [ -f "$HOME/got-migrations" ] || exit 1; cat "$HOME/got-migrations" ;; *) cat "$HOME/live-migrations" ;; esac ;;
  *-XAtq*) case "$1" in *quad_restore_check*) cat "$HOME/got" ;; *) cat "$HOME/live" ;; esac ;;
esac
EOF
printf '#!/usr/bin/env bash\necho "pg_restore $*" >> "$HOME/calls"\nexit "$(cat "$HOME/restore-rc")"\n' > "$Q/env/bin/pg_restore"
printf '#!/usr/bin/env bash\necho "alert $*" >> "$HOME/calls"\n' > "$Q/bin/healthcheck.sh"
chmod +x "$Q/env/bin/"* "$Q/bin/"*

run() { rc=0; : > "$T/calls"; bash "$here/restore-check.sh" > "$T/out" 2>&1 || rc=$?; }
is() { # what got want
  [ "$2" = "$3" ] || { echo "FAIL $1: wanted $3, got $2"; cat "$T/out" "$T/calls"; exit 1; }
  echo "ok   $1"
}
alerts() { grep -c '^alert' "$T/calls" || true; }
dropped() { tail -1 "$T/calls" | grep -c 'DROP DATABASE IF EXISTS quad_restore_check' || true; }

echo 0 > "$T/restore-rc"
printf 'm1\nm2\n' > "$T/live-migrations"
cp "$T/live-migrations" "$T/got-migrations"
: > "$Q/backups/quad-20261201-033000.dump"
: > "$Q/backups/quad-20261206-033000.dump"
printf 'public.a|5\npublic.b|7\n' > "$T/live"
printf 'public.a|5\npublic.b|3\n' > "$T/got"
run
is "a dump that live has grown past passes" "$rc" 0
is "and sends no alert" "$(alerts)" 0
is "and restores the newest dump into the scratch database, keeping the URL's options" \
  "$(grep -c 'pg_restore .*quad_restore_check?sslmode=disable .*quad-20261206-033000.dump' "$T/calls")" 1
is "and drops it afterwards" "$(dropped)" 1

printf 'public.a|5\npublic.b|9\n' > "$T/got"
run
is "a table with more rows restored than live fails" "$rc" 1
is "and alerts once" "$(alerts)" 1
is "and names the table in the journal" "$(grep -c 'public.b: 9 rows restored, 7 live' "$T/out")" 1
is "and still drops the scratch database" "$(dropped)" 1

printf 'public.a|5\n' > "$T/got"
run
is "a table missing from the restore fails" "$rc" 1
is "and alerts once" "$(alerts)" 1

printf 'public.a|5\npublic.b|7\npublic.c|0\n' > "$T/got"
run
is "a table missing from live fails" "$rc" 1

printf 'public.a|5\n' > "$T/got"
printf 'm1\n' > "$T/got-migrations"
run
is "a table a migration newer than the dump added passes" "$rc" 0
is "and sends no alert" "$(alerts)" 0
is "and the journal names the newer migration" "$(grep -c 'predates 1 migration(s) live has: m2' "$T/out")" 1
printf 'public.a|9\n' > "$T/got"
run
is "but more rows restored than live still fails" "$rc" 1
printf 'public.a|5\n' > "$T/got"
rm "$T/got-migrations"
run
is "a dump whose migration list cannot be read fails, though a table is missing" "$rc" 1
is "and alerts once" "$(alerts)" 1
cp "$T/live-migrations" "$T/got-migrations"

echo 1 > "$T/restore-rc"
run
is "a restore that fails fails the check" "$rc" 1
is "and alerts once" "$(alerts)" 1
is "and still drops the scratch database" "$(dropped)" 1
echo 0 > "$T/restore-rc"

age() { perl -e '$t = time - shift() * 3600; utime $t, $t, @ARGV' "$@"; } # hours files...
printf 'public.a|5\npublic.b|7\n' > "$T/got"
age 47 "$Q/backups/"*.dump
run
is "a dump just under two days old passes" "$rc" 0
age 49 "$Q/backups/"*.dump
run
is "a dump just over two days old fails" "$rc" 1
is "and alerts" "$(alerts)" 1

rm "$Q/backups/"*.dump
run
is "no dump at all fails" "$rc" 1
is "and alerts" "$(alerts)" 1

# healthcheck.sh alert: mails through Resend and runs none of the checks.
printf 'RESEND_API_KEY=k\nQUAD_ALERT_TO=ops@example.com\nEMAIL_FROM=a@example.com\nQUAD_TENANT_HOSTS=t=test.localhost\n' > "$Q/quad.env"
printf '#!/usr/bin/env bash\necho "curl ${*: -3}" >> "$HOME/calls"\n' > "$T/stub/curl"
printf '#!/bin/sh\necho {}\n' > "$Q/bin/node"
chmod +x "$T/stub/curl" "$Q/bin/node"
: > "$T/calls"
PATH="$T/stub:$PATH" bash "$here/healthcheck.sh" alert "subject" "text" > "$T/out" 2>&1
is "healthcheck.sh alert sends one mail and checks nothing" "$(cat "$T/calls")" "curl Content-Type: application/json -d {}"
echo "restore-check.test.sh: all passed"

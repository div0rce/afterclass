#!/usr/bin/env bash
# Quad — proves the Afterclass platform migration carries pre-platform data over intact.
#
# Builds a scratch database at the LAST PRE-PLATFORM schema, seeds old-shape rows (accounts, a
# username clash, friendships, guilds with several memberships each, placements), applies the
# platform migration on top, and asserts nothing was lost and the new invariants hold.
#
#   PSQL='docker compose exec -T postgres psql -U quad' bash scripts/check-legacy-migration.sh
#   PSQL='psql postgresql://quad:quad@127.0.0.1:5432' bash scripts/check-legacy-migration.sh
#
# PSQL must be a psql invocation with rights to create a database; `-d <name>` is appended to it.
# Only ever touches the scratch database it creates (quad_legacy_check).
set -euo pipefail

PSQL=${PSQL:-docker compose exec -T postgres psql -U quad}
DB=quad_legacy_check
MIGRATIONS="$(cd "$(dirname "$0")/.." && pwd)/packages/db/prisma/migrations"
PLATFORM=20261202120000_afterclass_platform

run() { $PSQL -d "$DB" -X -q -v ON_ERROR_STOP=1 "$@"; }
value() { run -At -c "$1"; }
expect() { # expect <description> <sql> <expected>
  local got; got=$(value "$2")
  if [ "$got" != "$3" ]; then echo "FAIL: $1 (expected '$3', got '$got')" >&2; exit 1; fi
  echo "ok: $1"
}

$PSQL -d postgres -X -q -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
trap '$PSQL -d postgres -X -q -c "DROP DATABASE IF EXISTS $DB" >/dev/null' EXIT

for dir in "$MIGRATIONS"/*/; do
  name=$(basename "$dir")
  [ "$name" = "$PLATFORM" ] && break
  run < "$dir/migration.sql" >/dev/null # stdin, so psql may run in a container
done

run <<'SQL'
INSERT INTO "Tenant"(id, slug, "publicTitle", status, "updatedAt") VALUES ('t1', 'rutgers', 'Rutgers Quad', 'active', now());
INSERT INTO "User"(id, email, "publicHandle", "displayName", status, "createdAt", "updatedAt") VALUES
  ('u1', 'ana@rutgers.edu',  'Ana',  'Ana A', 'active', now() - interval '5 days', now()),
  ('u2', 'ben@rutgers.edu',  'ben',  NULL,    'active', now() - interval '4 days', now()),
  ('u3', 'cy@rutgers.edu',   'ana',  NULL,    'active', now() - interval '3 days', now()),
  ('u4', 'dee@rutgers.edu',  NULL,   NULL,    'active', now() - interval '2 days', now()),
  ('u5', 'eli@rutgers.edu',  'eli',  NULL,    'active', now() - interval '1 days', now());
INSERT INTO "Membership"(id, "tenantId", "userId", role, status, "updatedAt")
  SELECT 'm_' || id, 't1', id, 'participant', 'active', now() FROM "User";
INSERT INTO "Canvas"(id, "tenantId", "termLabel", status, width, height, "updatedAt") VALUES ('c1', 't1', 'F26', 'active', 10, 10, now());
INSERT INTO pixel_events(id, tenant_id, canvas_id, user_id, type, seq, x, y, new_color, idempotency_key) VALUES
  ('e1', 't1', 'c1', 'u1', 'PixelPlaced', 1, 1, 1, 3, 'k1'),
  ('e2', 't1', 'c1', 'u2', 'PixelPlaced', 2, 2, 2, 4, 'k2');
INSERT INTO pixels(tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at) VALUES
  ('t1', 'c1', 1, 1, 3, 'u1', 'e1', 1, now()), ('t1', 'c1', 2, 2, 4, 'u2', 'e2', 2, now());
INSERT INTO friendships(id, tenant_id, requester_user_id, addressee_user_id, status, updated_at) VALUES
  ('f1', 't1', 'u1', 'u2', 'accepted', now()), ('f2', 't1', 'u3', 'u1', 'pending', now());
-- g1: founder u1 still a member. g2: founder u2 left; u3 joined first. g3: founded by u5, empty.
INSERT INTO guilds(id, tenant_id, slug, name, created_by_user_id, updated_at) VALUES
  ('g1', 't1', 'owls', 'Owls', 'u1', now()), ('g2', 't1', 'bees', 'Bees', 'u2', now()), ('g3', 't1', 'ants', 'Ants', 'u5', now());
INSERT INTO guild_memberships(id, tenant_id, guild_id, user_id, active, created_at) VALUES
  ('gm1', 't1', 'g1', 'u1', true,  now() - interval '9 days'),
  ('gm2', 't1', 'g2', 'u1', false, now() - interval '8 days'),  -- u1's second guild: history only
  ('gm3', 't1', 'g2', 'u3', false, now() - interval '7 days'),  -- no active flag: earliest wins
  ('gm4', 't1', 'g1', 'u3', false, now() - interval '6 days'),
  ('gm5', 't1', 'g2', 'u4', true,  now() - interval '5 days');
SQL

run < "$MIGRATIONS/$PLATFORM/migration.sql" >/dev/null
echo "applied $PLATFORM over legacy data"

expect 'every account kept'                 'select count(*) from "User"' 5
expect 'emails untouched'                   $'select string_agg(email, \',\' order by id) from "User"' 'ana@rutgers.edu,ben@rutgers.edu,cy@rutgers.edu,dee@rutgers.edu,eli@rutgers.edu'
expect 'oldest account keeps a clashing username' $'select "publicHandle" from "User" where id = \'u1\'' 'Ana'
expect 'later clash gets a suffix, not a loss'    $'select "publicHandle" ~ \'^ana_[0-9a-f]{6}$\' from "User" where id = \'u3\'' 't'
expect 'username keys are unique and lowercase'   'select count(distinct "handleKey") = count("handleKey") and bool_and("handleKey" = lower("publicHandle")) from "User" where "publicHandle" is not null' 't'
expect 'account without a username stays without' $'select "handleKey" is null from "User" where id = \'u4\'' 't'
expect 'every account has an invite code'   'select count(*) from "User" where "referralCode" is null' 0
expect 'invite codes are unique'            'select count(distinct "referralCode") from "User"' 5
expect 'placements kept'                    'select count(*) from pixel_events' 2
expect 'canvas ownership kept'              $'select string_agg(owner_user_id, \',\' order by x) from pixels' 'u1,u2'
expect 'friendships kept'                   $'select string_agg(status, \',\' order by id) from friendships' 'accepted,pending'
expect 'legacy memberships kept as history' 'select count(*) from guild_memberships' 5
expect 'one guild per player'               'select count(*) = count(distinct user_id) from guild_members' 't'
expect 'active guild carried over'          $'select guild_id from guild_members where user_id = \'u1\'' 'g1'
expect 'earliest guild when none active'    $'select guild_id from guild_members where user_id = \'u3\'' 'g2'
expect 'founder owns a guild they are in'   $'select user_id from guild_members where guild_id = \'g1\' and role = \'owner\'' 'u1'
expect 'longest-standing member owns an abandoned guild' $'select user_id from guild_members where guild_id = \'g2\' and role = \'owner\'' 'u3'
expect 'exactly one owner per populated guild' $'select count(*) from guild_members where role = \'owner\'' 2
expect 'nobody enrolled into an empty guild'  $'select count(*) from guild_members where guild_id = \'g3\'' 0
expect 'uncarried memberships are recorded'   $'select count(*) from guild_events where type = \'membership_kept_as_history\'' 2
expect 'new accounts default to a public profile' $'select count(*) from "User" where "profileVisibility" = \'public\' and "onboardedAt" is null and "phoneE164" is null' 5
expect 'no tickets invented'                'select count(*) from wallets' 0
echo "legacy migration check passed"

-- Additive: the growth report's inputs as views that name nobody (docs/ANALYTICS.md §13.4). The staff
-- Growth report and the read-only Ops MCP both read these, and the ops login role
-- (deploy/sql/ops-readonly-role.sql) can read only these. Creating a view takes no lock on a table.

-- One row per account: campus, sign-up time, tags, whether it came by invite, first play, and which
-- of days 1, 7 and 30 it played on. No id, email, handle or code. An account belongs to the campus
-- of its first membership. Load-test accounts (a true "isSynthetic", docs/TESTING.md) are left out;
-- the column is read through the row as JSON so this view is right before and after it exists.
CREATE VIEW "ops_signups" AS
SELECT m."tenantId" AS tenant_id,
  u."createdAt" AS created_at,
  u."signupSource" AS source,
  u."signupCampaign" AS campaign,
  EXISTS (SELECT 1 FROM platform_referrals r WHERE r.referred_user_id = u.id) AS referred,
  (SELECT min(p.first_at) FROM game_participation p WHERE p.user_id = u.id) AS first_play_at,
  ARRAY(SELECT DISTINCT (d.day - u."createdAt"::date)::int FROM game_days d
        WHERE d.user_id = u.id AND d.day IN (u."createdAt"::date + 1, u."createdAt"::date + 7, u."createdAt"::date + 30)) AS returned
FROM "User" u
JOIN LATERAL (SELECT "tenantId" FROM "Membership" WHERE "userId" = u.id ORDER BY "createdAt" LIMIT 1) m ON true
WHERE NOT coalesce((to_jsonb(u) ->> 'isSynthetic')::boolean, false);

-- The day counters with invite codes taken out: an invite_open row has no key, and `links` is how
-- many invite links its count came from.
CREATE VIEW "ops_daily_counters" AS
SELECT day, tenant_id, metric,
  CASE WHEN metric = 'invite_open' THEN NULL ELSE key END AS key,
  sum(n)::int AS n,
  (count(*) FILTER (WHERE metric = 'invite_open'))::int AS links
FROM daily_counters
GROUP BY day, tenant_id, metric, CASE WHEN metric = 'invite_open' THEN NULL ELSE key END;

-- Campus ids and titles, so a report can be asked for one campus.
CREATE VIEW "ops_campuses" AS
SELECT id, "publicTitle" AS title FROM "Tenant";

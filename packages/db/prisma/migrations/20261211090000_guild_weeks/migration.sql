-- Additive: guild progression (docs/LEADERBOARDS.md §Guild progression). One row per guild per closed
-- week in which it scored, written once by the timed pass. A score correction (staff removal, recount,
-- account standing) sets `recount` and the pass rewrites that week. Experience, level, streak and
-- weekly podiums are all read from these rows.
CREATE TABLE "guild_weeks" (
    "tenant_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "week_start" DATE NOT NULL,
    "score" INTEGER NOT NULL,
    "active_members" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "challenge_met" BOOLEAN NOT NULL,
    "recount" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_weeks_pkey" PRIMARY KEY ("guild_id","week_start")
);

CREATE INDEX "guild_weeks_tenant_id_week_start_idx" ON "guild_weeks"("tenant_id", "week_start");

ALTER TABLE "guild_weeks" ADD CONSTRAINT "guild_weeks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "guild_weeks" ADD CONSTRAINT "guild_weeks_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

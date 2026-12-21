-- Additive: the quick match (docs/FEED.md §7.6). Two new tables; no existing row changes. A play is
-- one hand a player locked, a match is one hand judged against another player's stored hand. Both
-- are deleted after 90 days and with the account.
CREATE TABLE "quick_plays" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "moves" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quick_plays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "quick_matches" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "challenger_user_id" TEXT NOT NULL,
    "defender_user_id" TEXT NOT NULL,
    "challenger_play_id" TEXT NOT NULL,
    "defender_play_id" TEXT NOT NULL,
    "challenger_moves" TEXT NOT NULL,
    "defender_moves" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quick_matches_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "quick_plays_tenant_id_user_id_at_idx" ON "quick_plays"("tenant_id", "user_id", "at");
CREATE INDEX "quick_plays_user_id_day_idx" ON "quick_plays"("user_id", "day");
CREATE INDEX "quick_plays_at_idx" ON "quick_plays"("at");
CREATE UNIQUE INDEX "quick_matches_challenger_user_id_defender_play_id_key" ON "quick_matches"("challenger_user_id", "defender_play_id");
CREATE UNIQUE INDEX "quick_matches_challenger_play_id_key" ON "quick_matches"("challenger_play_id");
CREATE INDEX "quick_matches_defender_play_id_idx" ON "quick_matches"("defender_play_id");
CREATE INDEX "quick_matches_at_idx" ON "quick_matches"("at");

ALTER TABLE "quick_plays" ADD CONSTRAINT "quick_plays_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quick_plays" ADD CONSTRAINT "quick_plays_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quick_matches" ADD CONSTRAINT "quick_matches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quick_matches" ADD CONSTRAINT "quick_matches_challenger_user_id_fkey" FOREIGN KEY ("challenger_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quick_matches" ADD CONSTRAINT "quick_matches_defender_user_id_fkey" FOREIGN KEY ("defender_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

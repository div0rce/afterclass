-- Additive: what a player tells us about themselves at first run, and day scores on the campus clock.

-- Graduation year (asked at first run), an optional Instagram handle (none by default), and when a
-- player last said they are under 18. All three are null for every existing account.
ALTER TABLE "User" ADD COLUMN "graduationYear" INTEGER;
ALTER TABLE "User" ADD COLUMN "instagramHandle" TEXT;
ALTER TABLE "User" ADD COLUMN "minorSaidAt" TIMESTAMP(3);

-- `game_days` on the campus clock: one row per player, game and campus-local day. Weekly boards read
-- it so a week starts at Monday 00:00 where the campus is, not at 00:00 UTC.
CREATE TABLE "campus_days" (
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "campus_days_pkey" PRIMARY KEY ("user_id","game_id","day")
);

CREATE INDEX "campus_days_tenant_id_game_id_day_idx" ON "campus_days"("tenant_id", "game_id", "day");

ALTER TABLE "campus_days" ADD CONSTRAINT "campus_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "campus_days" ADD CONSTRAINT "campus_days_score_nonnegative" CHECK ("score" >= 0);

-- History keeps its UTC days: the hour of an old play is not stored for every game, so it cannot be
-- moved to its campus day here. Quad's can be, from its event log, by the staff recount
-- (docs/LEADERBOARDS.md "Recount"). Boards read whole weeks, so only a play in the few hours between
-- the two midnights at a week's edge could sit in the neighbouring week.
INSERT INTO "campus_days" ("user_id", "game_id", "day", "tenant_id", "score")
SELECT "user_id", "game_id", "day", "tenant_id", "score" FROM "game_days";

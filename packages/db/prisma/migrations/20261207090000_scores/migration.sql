-- Additive: a per-season score tally for the scoreboards, and who lifted a board removal and why.

-- A player's points in one season of a game (Quad: pixels placed on one canvas). Season and
-- all-time boards read this instead of counting the event log on every request.
ALTER TABLE "game_participation" ADD COLUMN "score" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "game_participation" ADD CONSTRAINT "game_participation_score_nonnegative" CHECK ("score" >= 0);

-- Everyone who already played Quad starts with their real number: one point per pixel placed.
UPDATE "game_participation" p
SET "score" = e."n"
FROM (
  SELECT "user_id", "canvas_id", count(*)::int AS "n"
  FROM "pixel_events"
  WHERE "type" = 'PixelPlaced'
  GROUP BY "user_id", "canvas_id"
) e
WHERE p."game_id" = 'quad' AND p."user_id" = e."user_id" AND p."instance_id" = e."canvas_id";

-- The all-time board sums one university's seasons of one game.
CREATE INDEX "game_participation_tenant_id_game_id_idx" ON "game_participation"("tenant_id", "game_id");

-- Lifting a removal keeps the row; these say who put the player back and why.
ALTER TABLE "leaderboard_exclusions" ADD COLUMN "lifted_by_user_id" TEXT;
ALTER TABLE "leaderboard_exclusions" ADD COLUMN "lift_reason" TEXT;

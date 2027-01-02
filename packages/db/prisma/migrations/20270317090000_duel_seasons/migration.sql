-- Additive: monthly seasons for head-to-head ratings (docs/DUELS.md §3). A row from before has no
-- season yet; it gets one, with its rating as it stands, the next time its player finishes a match.
ALTER TABLE "duel_ratings" ADD COLUMN "season" TEXT;
ALTER TABLE "duel_ratings" ADD COLUMN "peak" INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE "duel_ratings" ADD COLUMN "last_peak" INTEGER;

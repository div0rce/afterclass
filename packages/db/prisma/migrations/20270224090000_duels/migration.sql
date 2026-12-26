-- Additive: head-to-head games (docs/DUELS.md). Two new tables; no existing row changes. A rating is
-- one player's standing in one game and is deleted with the account. A match is one finished game
-- with the commands it was decided from; it is deleted with either player's account.
CREATE TABLE "duel_ratings" (
    "user_id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "rating" INTEGER NOT NULL DEFAULT 1000,
    "played" INTEGER NOT NULL DEFAULT 0,
    "won" INTEGER NOT NULL DEFAULT 0,
    "lost" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "computer_streak" INTEGER NOT NULL DEFAULT 0,
    "played_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "duel_ratings_pkey" PRIMARY KEY ("user_id","game")
);

CREATE TABLE "duel_matches" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "seat_a" TEXT,
    "seat_b" TEXT,
    "computer_skill" DOUBLE PRECISION,
    "seed" INTEGER NOT NULL,
    "loadouts" JSONB NOT NULL,
    "log" JSONB NOT NULL,
    "winner_seat" INTEGER,
    "reason" TEXT NOT NULL,
    "length_ms" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "duel_matches_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "duel_ratings_tenant_id_game_rating_idx" ON "duel_ratings"("tenant_id", "game", "rating");
CREATE INDEX "duel_matches_finished_at_idx" ON "duel_matches"("finished_at");
CREATE INDEX "duel_matches_seat_a_finished_at_idx" ON "duel_matches"("seat_a", "finished_at");
CREATE INDEX "duel_matches_seat_b_finished_at_idx" ON "duel_matches"("seat_b", "finished_at");

ALTER TABLE "duel_ratings" ADD CONSTRAINT "duel_ratings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "duel_ratings" ADD CONSTRAINT "duel_ratings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "duel_matches" ADD CONSTRAINT "duel_matches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "duel_matches" ADD CONSTRAINT "duel_matches_seat_a_fkey" FOREIGN KEY ("seat_a") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "duel_matches" ADD CONSTRAINT "duel_matches_seat_b_fkey" FOREIGN KEY ("seat_b") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

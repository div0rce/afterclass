-- Additive: RPS (docs/RPS.md, ADR-0027). Four new tables; no existing table or row changes.
-- A match is its command log, replayed by @quad/core. Predictions hold a pick and whether it came
-- true, and nothing else: there is no points balance to move, buy or cash (ADR-0027).
CREATE TABLE "rps_tournaments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "best_of" INTEGER NOT NULL,
    "created_by" TEXT,
    "bracket" JSONB NOT NULL DEFAULT '[]',
    "out" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "rps_tournaments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rps_tournaments_status_check" CHECK ("status" IN ('open', 'live', 'done')),
    CONSTRAINT "rps_tournaments_best_of_check" CHECK ("best_of" IN (1, 3, 5, 7, 9))
);

CREATE TABLE "rps_entries" (
    "tournament_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "seed" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rps_entries_pkey" PRIMARY KEY ("tournament_id","user_id")
);

CREATE TABLE "rps_matches" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "seat_a" TEXT,
    "seat_b" TEXT,
    "config" JSONB NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "log" JSONB NOT NULL DEFAULT '[]',
    "winner_seat" INTEGER,
    "reason" TEXT,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "rps_matches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rps_matches_winner_seat_check" CHECK ("winner_seat" IS NULL OR "winner_seat" IN (0, 1))
);

-- A prediction is a pick of seat 0 or 1 and, once the match is over, whether it was right. No amount.
CREATE TABLE "rps_predictions" (
    "match_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "pick" INTEGER NOT NULL,
    "correct" BOOLEAN,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rps_predictions_pkey" PRIMARY KEY ("match_id","user_id"),
    CONSTRAINT "rps_predictions_pick_check" CHECK ("pick" IN (0, 1))
);

CREATE INDEX "rps_tournaments_tenant_id_created_at_idx" ON "rps_tournaments"("tenant_id", "created_at");
CREATE INDEX "rps_entries_user_id_idx" ON "rps_entries"("user_id");
CREATE UNIQUE INDEX "rps_matches_tournament_id_round_slot_key" ON "rps_matches"("tournament_id", "round", "slot");
CREATE INDEX "rps_matches_finished_at_idx" ON "rps_matches"("finished_at");
CREATE INDEX "rps_predictions_user_id_created_at_idx" ON "rps_predictions"("user_id", "created_at");

ALTER TABLE "rps_tournaments" ADD CONSTRAINT "rps_tournaments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rps_entries" ADD CONSTRAINT "rps_entries_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "rps_tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rps_entries" ADD CONSTRAINT "rps_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rps_matches" ADD CONSTRAINT "rps_matches_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "rps_tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rps_matches" ADD CONSTRAINT "rps_matches_seat_a_fkey" FOREIGN KEY ("seat_a") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "rps_matches" ADD CONSTRAINT "rps_matches_seat_b_fkey" FOREIGN KEY ("seat_b") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "rps_predictions" ADD CONSTRAINT "rps_predictions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "rps_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rps_predictions" ADD CONSTRAINT "rps_predictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Additive: Avalanche's Daily Chain (docs/AVALANCHE.md). One new table, one row per player per campus
-- day they started the puzzle. No existing table is touched.
CREATE TABLE "avalanche_chains" (
    "user_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "picks" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "score" INTEGER,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "avalanche_chains_pkey" PRIMARY KEY ("user_id","day"),
    CONSTRAINT "avalanche_chains_score_check" CHECK ("score" IS NULL OR "score" >= 0),
    CONSTRAINT "avalanche_chains_finished_check" CHECK (("score" IS NULL) = ("finished_at" IS NULL))
);

CREATE INDEX "avalanche_chains_tenant_id_day_score_idx" ON "avalanche_chains"("tenant_id", "day", "score");

ALTER TABLE "avalanche_chains" ADD CONSTRAINT "avalanche_chains_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

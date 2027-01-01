-- Additive: solo games (ADR-0048). One new table: a run is dealt with a seed and finished once, with the
-- touches it was played with and the score the server worked out from them.
CREATE TABLE "solo_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "seed" BIGINT NOT NULL,
    "version" INTEGER NOT NULL,
    "began_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "day" TEXT,
    "score" INTEGER,
    "ticks" INTEGER,
    "log" JSONB,

    CONSTRAINT "solo_runs_pkey" PRIMARY KEY ("id"),
    -- A run is either out or finished, never half of each.
    CONSTRAINT "solo_runs_ended_check" CHECK (("ended_at" IS NULL AND "day" IS NULL AND "score" IS NULL AND "ticks" IS NULL AND "log" IS NULL) OR ("ended_at" IS NOT NULL AND "day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND "score" >= 0 AND "ticks" > 0))
);

CREATE INDEX "solo_runs_tenant_id_game_day_score_idx" ON "solo_runs"("tenant_id", "game", "day", "score");
CREATE INDEX "solo_runs_user_id_game_score_idx" ON "solo_runs"("user_id", "game", "score");
CREATE INDEX "solo_runs_began_at_idx" ON "solo_runs"("began_at");

ALTER TABLE "solo_runs" ADD CONSTRAINT "solo_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "solo_runs" ADD CONSTRAINT "solo_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

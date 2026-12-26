-- Additive: Valentine (docs/VALENTINE.md). Four new tables; no existing row changes. An entry is a
-- player who joined a season, an answer is the option they picked on a card, a run is a campus's one
-- pairing and a result is what it gave one player. Entries, answers and results are deleted with the
-- account and when the season ends; a partner who deletes their account leaves a result with no partner.
CREATE TABLE "valentine_entries" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "gender" TEXT NOT NULL,
    "into" TEXT[],
    "goal" TEXT NOT NULL,
    "contact_kind" TEXT NOT NULL,
    "contact_value" TEXT NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT true,
    "joined_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "valentine_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "valentine_answers" (
    "user_id" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "card_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "option" SMALLINT NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT true,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "valentine_answers_pkey" PRIMARY KEY ("user_id","season","card_id")
);

CREATE TABLE "valentine_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "engine" TEXT NOT NULL,
    "bank" INTEGER NOT NULL,
    "pool" INTEGER NOT NULL,
    "pairs" INTEGER NOT NULL,
    "nobody" INTEGER NOT NULL,
    "low" INTEGER NOT NULL,
    "taken" INTEGER NOT NULL,
    "ran_at" TIMESTAMP(3) NOT NULL,
    "purged_at" TIMESTAMP(3),

    CONSTRAINT "valentine_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "valentine_results" (
    "user_id" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "matched" BOOLEAN NOT NULL,
    "partner_user_id" TEXT,
    "reason" TEXT,
    "shared" INTEGER NOT NULL DEFAULT 0,
    "agreed" INTEGER NOT NULL DEFAULT 0,
    "alike" TEXT[],

    CONSTRAINT "valentine_results_pkey" PRIMARY KEY ("user_id","season")
);

CREATE UNIQUE INDEX "valentine_entries_user_id_season_key" ON "valentine_entries"("user_id", "season");
CREATE INDEX "valentine_entries_tenant_id_season_idx" ON "valentine_entries"("tenant_id", "season");
CREATE INDEX "valentine_answers_tenant_id_season_card_id_idx" ON "valentine_answers"("tenant_id", "season", "card_id");
CREATE UNIQUE INDEX "valentine_runs_tenant_id_season_key" ON "valentine_runs"("tenant_id", "season");
CREATE INDEX "valentine_results_run_id_idx" ON "valentine_results"("run_id");
CREATE INDEX "valentine_results_partner_user_id_idx" ON "valentine_results"("partner_user_id");

ALTER TABLE "valentine_entries" ADD CONSTRAINT "valentine_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_entries" ADD CONSTRAINT "valentine_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_answers" ADD CONSTRAINT "valentine_answers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_answers" ADD CONSTRAINT "valentine_answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_runs" ADD CONSTRAINT "valentine_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_results" ADD CONSTRAINT "valentine_results_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_results" ADD CONSTRAINT "valentine_results_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "valentine_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_results" ADD CONSTRAINT "valentine_results_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "valentine_results" ADD CONSTRAINT "valentine_results_partner_user_id_fkey" FOREIGN KEY ("partner_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

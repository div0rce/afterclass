-- Additive: the daily game (docs/DAILY.md, ADR-0029). Five new tables; no existing table or row changes.
-- Prompts and their answer lists, the five prompts each campus day asks, one run per player (or guest)
-- per day, and one play per run per prompt. Points are worked out from the plays by @quad/core `daily`.
-- A run belongs to an account or to a guest's token hash, never both; an unclaimed guest run is deleted
-- when its day settles. Deleting an account deletes its runs and their plays (cascade).
CREATE TABLE "daily_prompts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_by" TEXT,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_day" DATE,
    "players" INTEGER,
    "entropy_bits" DOUBLE PRECISION,
    "top_share" DOUBLE PRECISION,

    CONSTRAINT "daily_prompts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "daily_prompts_kind_check" CHECK ("kind" IN ('fact', 'opinion')),
    CONSTRAINT "daily_prompts_status_check" CHECK ("status" IN ('draft', 'approved', 'retired'))
);

CREATE TABLE "daily_answers" (
    "id" TEXT NOT NULL,
    "prompt_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_answers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "daily_days" (
    "tenant_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "prompt_ids" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMP(3),
    "players" INTEGER,

    CONSTRAINT "daily_days_pkey" PRIMARY KEY ("tenant_id","day")
);

CREATE TABLE "daily_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "user_id" TEXT,
    "guest_key" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "provisional" INTEGER,
    "settled" INTEGER,
    "score_paid" INTEGER,

    CONSTRAINT "daily_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "daily_runs_owner_check" CHECK (("user_id" IS NULL) <> ("guest_key" IS NULL))
);

CREATE TABLE "daily_plays" (
    "run_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt_id" TEXT NOT NULL,
    "served_at" TIMESTAMP(3) NOT NULL,
    "answered_at" TIMESTAMP(3),
    "typed" TEXT,
    "answer_id" TEXT,
    "added_late" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_at" TIMESTAMP(3),
    "provisional" INTEGER,
    "settled" INTEGER,

    CONSTRAINT "daily_plays_pkey" PRIMARY KEY ("run_id","position"),
    CONSTRAINT "daily_plays_position_check" CHECK ("position" BETWEEN 1 AND 5)
);

CREATE INDEX "daily_prompts_tenant_id_status_kind_last_day_idx" ON "daily_prompts"("tenant_id", "status", "kind", "last_day");
CREATE INDEX "daily_answers_prompt_id_idx" ON "daily_answers"("prompt_id");
CREATE INDEX "daily_days_settled_at_idx" ON "daily_days"("settled_at");
CREATE INDEX "daily_runs_tenant_id_day_settled_idx" ON "daily_runs"("tenant_id", "day", "settled");
CREATE UNIQUE INDEX "daily_runs_tenant_id_day_user_id_key" ON "daily_runs"("tenant_id", "day", "user_id");
CREATE UNIQUE INDEX "daily_runs_guest_key_key" ON "daily_runs"("guest_key");
CREATE INDEX "daily_plays_prompt_id_answer_id_idx" ON "daily_plays"("prompt_id", "answer_id");

ALTER TABLE "daily_prompts" ADD CONSTRAINT "daily_prompts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_answers" ADD CONSTRAINT "daily_answers_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "daily_prompts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_days" ADD CONSTRAINT "daily_days_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_runs" ADD CONSTRAINT "daily_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_runs" ADD CONSTRAINT "daily_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_plays" ADD CONSTRAINT "daily_plays_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "daily_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_plays" ADD CONSTRAINT "daily_plays_prompt_id_fkey" FOREIGN KEY ("prompt_id") REFERENCES "daily_prompts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_plays" ADD CONSTRAINT "daily_plays_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "daily_answers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

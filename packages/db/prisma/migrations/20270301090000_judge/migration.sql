-- Additive: the judge (ADR-0046). Two new tables; nothing existing changes.
CREATE TABLE "experiment_runs" (
    "id" TEXT NOT NULL,
    "plan_hash" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "experiment_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "experiment_runs_plan_hash_check" CHECK ("plan_hash" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE "experiment_reads" (
    "experiment" TEXT NOT NULL,
    "due" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "verdict" TEXT NOT NULL,
    "because" TEXT NOT NULL,
    "winner" TEXT,
    "numbers" JSONB NOT NULL,

    CONSTRAINT "experiment_reads_pkey" PRIMARY KEY ("experiment", "due"),
    -- A read is never early. A weekly check can only stop an experiment or let it go on: it can never win one.
    CONSTRAINT "experiment_reads_due_check" CHECK ("at" >= "due"),
    CONSTRAINT "experiment_reads_verdict_check" CHECK (
      ("kind" = 'read' AND "verdict" IN ('met', 'not_met', 'short') AND ("winner" IS NOT NULL OR "verdict" = 'short'))
      OR ("kind" = 'check' AND (("verdict" = 'fine' AND "winner" IS NULL) OR ("verdict" = 'stopped' AND "winner" IS NOT NULL)))
    )
);

-- Over once: one read names a winner, and there is no second.
CREATE UNIQUE INDEX "experiment_reads_one_winner" ON "experiment_reads"("experiment") WHERE "winner" IS NOT NULL;

ALTER TABLE "experiment_reads" ADD CONSTRAINT "experiment_reads_experiment_fkey" FOREIGN KEY ("experiment") REFERENCES "experiment_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "experiment_runs_reject_update_delete"
BEFORE UPDATE OR DELETE ON "experiment_runs"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();
CREATE TRIGGER "experiment_runs_reject_truncate"
BEFORE TRUNCATE ON "experiment_runs"
FOR EACH STATEMENT EXECUTE FUNCTION "quad_reject_append_only_mutation"();
CREATE TRIGGER "experiment_reads_reject_update_delete"
BEFORE UPDATE OR DELETE ON "experiment_reads"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();
CREATE TRIGGER "experiment_reads_reject_truncate"
BEFORE TRUNCATE ON "experiment_reads"
FOR EACH STATEMENT EXECUTE FUNCTION "quad_reject_append_only_mutation"();

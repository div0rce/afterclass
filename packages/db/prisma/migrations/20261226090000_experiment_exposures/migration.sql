-- Additive: exposures to a randomized holdout (docs/EXPERIMENTS.md, first used by Quad Pulse, P-01 and
-- ADR-0022). One new table. Nothing existing changes.
CREATE TABLE "experiment_exposures" (
    "id" TEXT NOT NULL,
    "experiment" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "arm" TEXT NOT NULL,
    "zero_charges" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "experiment_exposures_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "experiment_exposures_arm_check" CHECK ("arm" IN ('pulse', 'holdout'))
);

CREATE INDEX "experiment_exposures_experiment_created_at_idx" ON "experiment_exposures"("experiment", "created_at");
CREATE INDEX "experiment_exposures_user_id_created_at_idx" ON "experiment_exposures"("user_id", "created_at");

ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

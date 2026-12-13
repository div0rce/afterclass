-- Additive: the name pre-screen against the human-only queue (docs/EXPERIMENTS.md U-01, docs/UCOMPUTE.md §2a).
-- The arm CHECK widens to two new values, and two nullable columns say which name an exposure is about
-- (the thing a staff report would be filed against). Every stored row stays valid; the previous app
-- never writes the new columns.
ALTER TABLE "experiment_exposures" DROP CONSTRAINT "experiment_exposures_arm_check";
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_arm_check" CHECK ("arm" IN ('pulse', 'holdout', 'bandit', 'rotation', 'prescreen', 'human'));

ALTER TABLE "experiment_exposures" ADD COLUMN "target_type" TEXT;
ALTER TABLE "experiment_exposures" ADD COLUMN "target_id" TEXT;

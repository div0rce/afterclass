-- Additive: the name pre-screen against the human-only queue (docs/EXPERIMENTS.md U-01, docs/UCOMPUTE.md §2a).
-- The arm CHECK widens to two new values, and two nullable columns say which name an exposure is about
-- (the thing a staff report would be filed against). Every stored row stays valid; the previous app
-- never writes the new columns.
ALTER TABLE "experiment_exposures" DROP CONSTRAINT "experiment_exposures_arm_check";
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_arm_check" CHECK ("arm" IN ('pulse', 'holdout', 'bandit', 'rotation', 'prescreen', 'human'));

ALTER TABLE "experiment_exposures" ADD COLUMN "target_type" TEXT;
ALTER TABLE "experiment_exposures" ADD COLUMN "target_id" TEXT;
-- Whether the pre-screen gave no usable answer for this name (timeout, error), so the rules decided
-- alone. Null in the human-only arm, which asks nothing.
ALTER TABLE "experiment_exposures" ADD COLUMN "fell_back" BOOLEAN;

-- A decided report is never rewritten. A reporter may file again about the same thing once staff have
-- decided their last report (a renamed player or guild is a new name to judge); each such report is a
-- new round. Existing rows are round 0, so the one-per-reporter-per-thing rule they were filed under
-- still holds for them. The previous app files player reports exactly as before (round 0, a second one
-- is refused); its automatic-flag upsert names the old three-column key and fails, which that app
-- already catches and logs: a flag is missed during a rollback, nothing else.
ALTER TABLE "content_reports" ADD COLUMN "round" INTEGER NOT NULL DEFAULT 0;
DROP INDEX "content_reports_reporter_user_id_target_type_target_id_key";
CREATE UNIQUE INDEX "content_reports_reporter_user_id_target_type_target_id_round_key" ON "content_reports"("reporter_user_id", "target_type", "target_id", "round");

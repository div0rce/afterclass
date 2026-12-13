-- Additive: offers on the homepage card, bandit against rotation (ADR-0023, docs/EXPERIMENTS.md O-01).
-- Two CHECKs widen to allow the new values and one index is added; no table or column changes, and every row already stored
-- stays valid. The previous app writes only values both versions accept.
ALTER TABLE "decisions" DROP CONSTRAINT "decisions_action_check";
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_action_check" CHECK ("action" IN ('territory', 'play_quad', 'sponsor_offer', 'plus_offer', 'store_offer', 'none'));

ALTER TABLE "experiment_exposures" DROP CONSTRAINT "experiment_exposures_arm_check";
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_arm_check" CHECK ("arm" IN ('pulse', 'holdout', 'bandit', 'rotation'));

-- The bandit reads its own closed decisions at one campus on every enrolled homepage load: index the
-- campus and policy so that read does not scan every campus's 90 days of decisions.
CREATE INDEX "decisions_tenant_id_policy_idx" ON "decisions"("tenant_id", "policy");

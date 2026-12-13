-- Additive: offers on the homepage card, bandit against rotation (ADR-0023, docs/EXPERIMENTS.md O-01).
-- Two CHECKs widen to allow the new values; no table or column changes, and every row already stored
-- stays valid. The previous app writes only values both versions accept.
ALTER TABLE "decisions" DROP CONSTRAINT "decisions_action_check";
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_action_check" CHECK ("action" IN ('territory', 'play_quad', 'sponsor_offer', 'plus_offer', 'store_offer', 'none'));

ALTER TABLE "experiment_exposures" DROP CONSTRAINT "experiment_exposures_arm_check";
ALTER TABLE "experiment_exposures" ADD CONSTRAINT "experiment_exposures_arm_check" CHECK ("arm" IN ('pulse', 'holdout', 'bandit', 'rotation'));

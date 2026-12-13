-- Additive: the decision contract (ADR-0021). One new table of delivered recommendations and their
-- terminal outcome. Nothing existing changes.
CREATE TABLE "decisions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "candidates" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "outcome" TEXT,
    "outcome_at" TIMESTAMP(3),

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "decisions_action_check" CHECK ("action" IN ('territory', 'play_quad', 'sponsor_offer', 'none')),
    -- NO_ACTION can never be "acted" on: it showed nothing.
    CONSTRAINT "decisions_outcome_check" CHECK ("outcome" IS NULL OR "outcome" = 'none' OR ("outcome" = 'acted' AND "action" <> 'none')),
    -- An outcome and its time are written together, by the one conditional update that closes a decision.
    CONSTRAINT "decisions_outcome_at_check" CHECK (("outcome" IS NULL) = ("outcome_at" IS NULL))
);

CREATE INDEX "decisions_user_id_created_at_idx" ON "decisions"("user_id", "created_at");
CREATE INDEX "decisions_created_at_idx" ON "decisions"("created_at");

ALTER TABLE "decisions" ADD CONSTRAINT "decisions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

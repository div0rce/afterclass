-- Additive: money gates (ADR-0020, docs/ECONOMY.md "Money gates"). One new table; no existing table
-- is touched. A money surface is open only while its row here is 'approved'.
CREATE TABLE "money_gates" (
    "surface" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "evidence_kind" TEXT NOT NULL,
    "evidence_value" INTEGER,
    "evidence_source" TEXT,
    "experiment_id" TEXT,
    "experiment_grade" TEXT,
    "reason" TEXT NOT NULL,
    "proposed_by_user_id" TEXT,
    "proposed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by_user_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "revoked_by_user_id" TEXT,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "money_gates_pkey" PRIMARY KEY ("surface"),
    CONSTRAINT "money_gates_surface_check" CHECK ("surface" IN ('plus', 'store', 'market', 'sponsors', 'ads')),
    CONSTRAINT "money_gates_state_check" CHECK ("state" IN ('proposed', 'approved', 'revoked')),
    CONSTRAINT "money_gates_reason_check" CHECK (length(btrim("reason")) > 0),
    -- Evidence is real or there is none: each kind carries its own fields.
    CONSTRAINT "money_gates_evidence_check" CHECK (
        ("evidence_kind" = 'active-users' AND "evidence_value" > 0 AND length(btrim(coalesce("evidence_source", ''))) > 0)
        OR ("evidence_kind" = 'experiment' AND length(btrim(coalesce("experiment_id", ''))) > 0 AND length(btrim(coalesce("experiment_grade", ''))) > 0)
        OR ("evidence_kind" = 'pre-gate launch' AND "proposed_by_user_id" IS NULL)
    ),
    -- Anything staff record names who proposed it.
    CONSTRAINT "money_gates_proposer_check" CHECK ("evidence_kind" = 'pre-gate launch' OR "proposed_by_user_id" IS NOT NULL),
    -- The two-person rule, as for sponsor placements: whoever proposed a gate never approves it.
    CONSTRAINT "money_gates_approver_check" CHECK ("approved_by_user_id" IS NULL OR "proposed_by_user_id" IS NULL OR "approved_by_user_id" <> "proposed_by_user_id"),
    CONSTRAINT "money_gates_approved_check" CHECK ("state" <> 'approved' OR ("approved_at" IS NOT NULL AND ("approved_by_user_id" IS NOT NULL OR "evidence_kind" = 'pre-gate launch'))),
    CONSTRAINT "money_gates_revoked_check" CHECK ("state" <> 'revoked' OR ("revoked_at" IS NOT NULL AND "revoked_by_user_id" IS NOT NULL))
);

-- Surfaces live before M6 stay as they were on deploy: each still needs its own switch too (Stripe
-- configured, a price set, market.open), so this opens nothing that was closed. Ads are not seeded:
-- there is no ad surface, and the first one needs a real approval. An admin can revoke any of these.
INSERT INTO "money_gates" ("surface", "state", "evidence_kind", "reason", "approved_at")
VALUES
    ('plus', 'approved', 'pre-gate launch', 'live before M6', CURRENT_TIMESTAMP),
    ('store', 'approved', 'pre-gate launch', 'live before M6', CURRENT_TIMESTAMP),
    ('market', 'approved', 'pre-gate launch', 'live before M6', CURRENT_TIMESTAMP),
    ('sponsors', 'approved', 'pre-gate launch', 'live before M6', CURRENT_TIMESTAMP);

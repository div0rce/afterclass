-- The money ledger (ADR-0033): one row per payment received or taken back, posted from the records
-- the Stripe webhook already keeps. Additive.
CREATE TABLE "money_events" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "tenant_id" TEXT,
    "user_id" TEXT,
    "sponsor_id" TEXT,
    "decision_action" TEXT,
    "decision_policy" TEXT,
    "posted_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "money_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "money_events_source_kind_ref_key" ON "money_events"("source", "kind", "ref");
CREATE INDEX "money_events_at_idx" ON "money_events"("at");
CREATE INDEX "money_events_tenant_id_at_idx" ON "money_events"("tenant_id", "at");
CREATE INDEX "money_events_user_id_idx" ON "money_events"("user_id");

ALTER TABLE "money_events" ADD CONSTRAINT "money_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "money_events" ADD CONSTRAINT "money_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "money_events" ADD CONSTRAINT "money_events_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Additive: the slot book's log (ADR-0043). One new table: a row when staff put a campus week on sale and one
-- for each bid. Append-only, so who won a week and what they owe can always be worked out again.
CREATE TABLE "slot_log" (
    "seq" BIGSERIAL NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "week" TEXT NOT NULL,
    "sponsor_id" TEXT,
    "shares" INTEGER NOT NULL,
    "cents" INTEGER NOT NULL,
    "by_user_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "slot_log_pkey" PRIMARY KEY ("seq"),
    CONSTRAINT "slot_log_week_check" CHECK ("week" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    CONSTRAINT "slot_log_amounts_check" CHECK ("shares" >= 0 AND "cents" >= 1)
);

CREATE INDEX "slot_log_tenant_id_week_seq_idx" ON "slot_log"("tenant_id", "week", "seq");
-- A week is put on sale once: its row has no shop.
CREATE UNIQUE INDEX "slot_log_on_sale_key" ON "slot_log"("tenant_id", "week") WHERE "sponsor_id" IS NULL;

ALTER TABLE "slot_log" ADD CONSTRAINT "slot_log_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "slot_log_reject_update_delete"
BEFORE UPDATE OR DELETE ON "slot_log"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

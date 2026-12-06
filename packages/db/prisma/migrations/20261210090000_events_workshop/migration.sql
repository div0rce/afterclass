-- Additive: what running an event needs beyond its definition (docs/EVENTS.md), and the lookups the
-- workshop review queue and the creator dashboard make (docs/WORKSHOP.md).

-- Staff mark an event "major": only then may a text be asked for before it starts.
ALTER TABLE "events" ADD COLUMN "major" BOOLEAN NOT NULL DEFAULT false;
-- Each is set once, by whichever server gets there first, so every step happens exactly once:
-- the bracket was drawn, the reminder texts were asked for, the start was announced in the inbox.
ALTER TABLE "events" ADD COLUMN "seeded_at" TIMESTAMP(3);
ALTER TABLE "events" ADD COLUMN "reminded_at" TIMESTAMP(3);
ALTER TABLE "events" ADD COLUMN "started_at" TIMESTAMP(3);
-- When it was published. A cancelled event that never was stays out of players' sight, like a draft.
ALTER TABLE "events" ADD COLUMN "published_at" TIMESTAMP(3);

-- Paid entry and cash prizes are disabled (ADR-0011). The API refuses any other value; this keeps
-- the rule true whatever writes the row.
ALTER TABLE "events" ADD CONSTRAINT "events_no_money" CHECK ("entry_fee_cents" = 0 AND "cash_prize_cents" = 0);

-- An entry is a player or a guild, never both and never neither.
ALTER TABLE "event_entries" ADD CONSTRAINT "event_entries_one_entrant" CHECK (("user_id" IS NULL) <> ("guild_id" IS NULL));

-- The review queue reads one university's submissions by status, oldest first.
CREATE INDEX "items_tenant_status_idx" ON "items"("tenant_id", "status", "created_at");
-- A creator's sales are their `creator.sale` ledger lines, grouped by the item they name.
CREATE INDEX "ledger_entries_user_kind_ref_idx" ON "ledger_entries"("user_id", "kind", "ref_id");

-- The staff record is read per university: which university an action happened at, not where
-- its actor holds a membership. Older rows (school work) stay null and show at no university.
ALTER TABLE "staff_actions" ADD COLUMN "tenant_id" TEXT;
CREATE INDEX "staff_actions_tenant_id_created_at_idx" ON "staff_actions"("tenant_id", "created_at");

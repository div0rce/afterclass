-- Additive: invite-only events and their access codes (docs/EVENTS.md §3a). One new table, one
-- column with a default on events, one nullable column on event_entries. Nothing is rewritten.
ALTER TABLE "events" ADD COLUMN "invite_only" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "event_access_codes" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "max_uses" INTEGER NOT NULL,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_access_codes_pkey" PRIMARY KEY ("id"),
    -- A code is never used more often than it allows, whatever the code above it does.
    CONSTRAINT "event_access_codes_uses_check" CHECK ("max_uses" >= 1 AND "uses" >= 0 AND "uses" <= "max_uses")
);

CREATE UNIQUE INDEX "event_access_codes_event_id_code_hash_key" ON "event_access_codes"("event_id", "code_hash");

ALTER TABLE "event_access_codes" ADD CONSTRAINT "event_access_codes_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_entries" ADD COLUMN "access_code_id" TEXT;

-- The column is new and empty: checking the key scans nothing.
ALTER TABLE "event_entries" ADD CONSTRAINT "event_entries_access_code_id_fkey" FOREIGN KEY ("access_code_id") REFERENCES "event_access_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

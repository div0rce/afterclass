-- Additive: each guild entry's roster as it stood when registration closed (docs/EVENTS.md §Guild
-- entries). Written once, under the event's lock, by the first pass after the close; `rostered_at`
-- says it has been. Until then the guild's current members stand in for it.
ALTER TABLE "events" ADD COLUMN "rostered_at" TIMESTAMP(3);

CREATE TABLE "event_entry_members" (
    "entry_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "event_entry_members_pkey" PRIMARY KEY ("entry_id","user_id")
);

CREATE INDEX "event_entry_members_user_id_idx" ON "event_entry_members"("user_id");

ALTER TABLE "event_entry_members" ADD CONSTRAINT "event_entry_members_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "event_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_entry_members" ADD CONSTRAINT "event_entry_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

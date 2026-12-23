-- Additive: staff notes on a campus's feed (docs/FEED.md §3a). One new table; no existing row changes.
-- `created_by` is a plain id with no foreign key, so a note outlives the staff account that wrote it.
CREATE TABLE "feed_notes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "href" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "feed_notes_tenant_id_starts_at_ends_at_idx" ON "feed_notes"("tenant_id", "starts_at", "ends_at");

ALTER TABLE "feed_notes" ADD CONSTRAINT "feed_notes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

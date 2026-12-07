-- Additive: sponsors and their "Presented by" placements (docs/SPONSORS.md). Two new tables; no
-- existing table is touched. Views and clicks are counted in daily_counters, which already exists.
CREATE TABLE "sponsors" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT NOT NULL,

    CONSTRAINT "sponsors_pkey" PRIMARY KEY ("id"),
    -- ADR-0013 §2 item 5 and ADR-0015: never alcohol, gambling, crypto or paid loot boxes.
    CONSTRAINT "sponsors_category_check" CHECK ("category" IN ('food', 'retail', 'tech', 'education', 'campus', 'local', 'entertainment', 'fitness', 'jobs', 'other'))
);

CREATE TABLE "sponsor_placements" (
    "id" TEXT NOT NULL,
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "slot" TEXT NOT NULL,
    "event_slug" TEXT,
    "text" TEXT NOT NULL,
    "image_url" TEXT,
    "link" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT NOT NULL,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by_user_id" TEXT,
    "ended_at" TIMESTAMP(3),
    "ended_by_user_id" TEXT,

    CONSTRAINT "sponsor_placements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sponsor_placements_status_check" CHECK ("status" IN ('draft', 'approved', 'ended')),
    CONSTRAINT "sponsor_placements_slot_check" CHECK ("slot" IN ('game', 'event')),
    CONSTRAINT "sponsor_placements_event_check" CHECK ("slot" <> 'event' OR "event_slug" IS NOT NULL),
    CONSTRAINT "sponsor_placements_window_check" CHECK ("ends_at" > "starts_at"),
    -- The two-person rule: whoever made a placement never approves it.
    CONSTRAINT "sponsor_placements_reviewer_check" CHECK ("reviewed_by_user_id" IS NULL OR "reviewed_by_user_id" <> "created_by_user_id"),
    CONSTRAINT "sponsor_placements_approved_check" CHECK ("status" <> 'approved' OR "reviewed_by_user_id" IS NOT NULL)
);

CREATE INDEX "sponsor_placements_slot_status_ends_at_idx" ON "sponsor_placements"("slot", "status", "ends_at");

ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

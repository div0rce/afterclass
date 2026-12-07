-- Additive: the campus ambassador program (docs/AMBASSADORS.md). One new table; no existing table is
-- touched. One row per player per campus per term.
CREATE TABLE "ambassadors" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "term_starts_at" TIMESTAMP(3) NOT NULL,
    "term_ends_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT NOT NULL,
    "applied_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "decided_by_user_id" TEXT,

    CONSTRAINT "ambassadors_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ambassadors_status_check" CHECK ("status" IN ('pending', 'active', 'declined', 'removed')),
    -- An active or removed ambassadorship was approved, so it has a start.
    CONSTRAINT "ambassadors_approved_check" CHECK ("status" NOT IN ('active', 'removed') OR "approved_at" IS NOT NULL)
);

CREATE UNIQUE INDEX "ambassadors_tenant_id_user_id_term_key" ON "ambassadors"("tenant_id", "user_id", "term");
CREATE INDEX "ambassadors_tenant_id_term_status_idx" ON "ambassadors"("tenant_id", "term", "status");

ALTER TABLE "ambassadors" ADD CONSTRAINT "ambassadors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

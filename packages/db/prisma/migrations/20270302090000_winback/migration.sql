-- Additive: save and win back (ADR-0039). One new table and two nullable columns.
ALTER TABLE "User" ADD COLUMN "offersOffAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "plusCheckoutAt" TIMESTAMP(3);

CREATE TABLE "winbacks" (
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "arm" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "emailed_at" TIMESTAMP(3),

    CONSTRAINT "winbacks_pkey" PRIMARY KEY ("kind", "ref"),
    CONSTRAINT "winbacks_kind_check" CHECK ("kind" IN ('leaving', 'unpaid', 'store_unpaid', 'ended')),
    -- The held half is never mailed: a row that says otherwise is refused.
    CONSTRAINT "winbacks_arm_check" CHECK ("arm" = 'sent' OR ("arm" = 'held' AND "emailed_at" IS NULL))
);

CREATE INDEX "winbacks_user_id_at_idx" ON "winbacks"("user_id", "at");
CREATE INDEX "winbacks_at_idx" ON "winbacks"("at");

ALTER TABLE "winbacks" ADD CONSTRAINT "winbacks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "winbacks" ADD CONSTRAINT "winbacks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

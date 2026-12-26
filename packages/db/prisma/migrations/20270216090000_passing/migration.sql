-- Additive: passing (docs/PASSING.md). Three new tables; no existing row changes.
-- Who turned passing on, the random codes their phones broadcast (deleted two days after their slot),
-- and which two players were near each other on which campus day. No place and no time is stored.
CREATE TABLE "passing_prefs" (
    "user_id" TEXT NOT NULL,
    "on_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "passing_prefs_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "passing_codes" (
    "code" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "slot" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "passing_codes_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "passes" (
    "tenant_id" TEXT NOT NULL,
    "low_user_id" TEXT NOT NULL,
    "high_user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "shown_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "passes_pkey" PRIMARY KEY ("low_user_id", "high_user_id", "day"),
    CONSTRAINT "passes_order_check" CHECK ("low_user_id" COLLATE "C" < "high_user_id" COLLATE "C")
);

CREATE UNIQUE INDEX "passing_codes_user_id_slot_key" ON "passing_codes"("user_id", "slot");
CREATE INDEX "passing_codes_slot_idx" ON "passing_codes"("slot");
CREATE INDEX "passes_high_user_id_day_idx" ON "passes"("high_user_id", "day");
CREATE INDEX "passes_low_user_id_day_idx" ON "passes"("low_user_id", "day");
CREATE INDEX "passes_tenant_id_day_idx" ON "passes"("tenant_id", "day");
CREATE INDEX "passes_day_idx" ON "passes"("day");

ALTER TABLE "passing_prefs" ADD CONSTRAINT "passing_prefs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "passing_codes" ADD CONSTRAINT "passing_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "passes" ADD CONSTRAINT "passes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "passes" ADD CONSTRAINT "passes_low_user_id_fkey" FOREIGN KEY ("low_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "passes" ADD CONSTRAINT "passes_high_user_id_fkey" FOREIGN KEY ("high_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

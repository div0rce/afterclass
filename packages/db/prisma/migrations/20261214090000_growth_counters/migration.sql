-- Additive: growth measurement (docs/ANALYTICS.md §13). Three nullable columns on "User" for the
-- campaign tags an account arrived with, and a counters table that names nobody. Nullable columns
-- with no default and a new table are catalogue changes: no rewrite, no lock beyond a moment.
ALTER TABLE "User" ADD COLUMN "signupSource" TEXT;
ALTER TABLE "User" ADD COLUMN "signupMedium" TEXT;
ALTER TABLE "User" ADD COLUMN "signupCampaign" TEXT;

CREATE TABLE "daily_counters" (
    "day" DATE NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "metric" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT '',
    "n" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_counters_pkey" PRIMARY KEY ("day","tenant_id","metric","key")
);

CREATE INDEX "daily_counters_metric_day_idx" ON "daily_counters"("metric", "day");

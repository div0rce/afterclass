-- Active players on the campus clock (docs/ANALYTICS.md §13.5). One row per player, campus and
-- campus-local day with at least one play on any Afterclass game, with that day's first and last play.
-- Written by every play the platform counts; read only for counts in the staff Growth report.
CREATE TABLE "active_days" (
    "tenant_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "user_id" TEXT NOT NULL,
    "first_at" TIMESTAMP(3) NOT NULL,
    "last_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "active_days_pkey" PRIMARY KEY ("tenant_id","day","user_id")
);

-- CreateIndex
CREATE INDEX "active_days_day_idx" ON "active_days"("day");

-- CreateIndex
CREATE INDEX "active_days_user_id_idx" ON "active_days"("user_id");

-- AddForeignKey
ALTER TABLE "active_days" ADD CONSTRAINT "active_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill from Quad's placements, the only game with plays so far (Avalanche, removed, kept its
-- plays only as UTC days in game_days and is left out). Every campus then ran on America/New_York
-- (@quad/config TENANTS). Load-test accounts are left out, as a play from one is never counted.
INSERT INTO "active_days" ("tenant_id", "day", "user_id", "first_at", "last_at")
SELECT e.tenant_id, (e.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/New_York')::date, e.user_id, min(e.created_at), max(e.created_at)
FROM "pixel_events" e
JOIN "User" u ON u.id = e.user_id AND NOT u."isSynthetic"
WHERE e.type = 'PixelPlaced'
GROUP BY 1, 2, 3
ON CONFLICT DO NOTHING;

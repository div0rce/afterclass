-- Additive: release alerts (docs/NOTIFICATIONS.md §13). One new table, one row per player per game,
-- inserted before the alert goes out so it goes out once. No existing row changes.
CREATE TABLE "release_alerts" (
    "game_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "release_at" TIMESTAMP(3) NOT NULL,
    "emailed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_alerts_pkey" PRIMARY KEY ("game_id","user_id")
);

CREATE INDEX "release_alerts_user_id_idx" ON "release_alerts"("user_id");

ALTER TABLE "release_alerts" ADD CONSTRAINT "release_alerts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

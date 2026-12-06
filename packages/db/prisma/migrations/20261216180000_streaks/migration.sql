-- Additive: streaks, freezes, dailies and the comeback bonus (docs/RETENTION.md). One new table,
-- one row per player who has played since it shipped. No existing table is touched.
CREATE TABLE "streaks" (
    "user_id" TEXT NOT NULL,
    "current" INTEGER NOT NULL DEFAULT 0,
    "best" INTEGER NOT NULL DEFAULT 0,
    "last_day" DATE,
    "day_score" INTEGER NOT NULL DEFAULT 0,
    "freezes" INTEGER NOT NULL DEFAULT 0,
    "comeback_day" DATE,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "streaks_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "streaks_counts_check" CHECK ("freezes" >= 0 AND "current" >= 0 AND "best" >= "current")
);

ALTER TABLE "streaks" ADD CONSTRAINT "streaks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Additive: upgrades earned in a solo game (ADR-0060). A run says whether the player brought anything and
-- what, as it was when it was dealt, and one new table holds what each player has earned and bought.
ALTER TABLE "solo_runs" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'plain';
ALTER TABLE "solo_runs" ADD COLUMN "kit" JSONB;
ALTER TABLE "solo_runs" ADD CONSTRAINT "solo_runs_kind_check" CHECK ("kind" = 'plain' OR ("kind" = 'kit' AND "kit" IS NOT NULL));

CREATE TABLE "solo_progress" (
    "user_id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "earned" INTEGER NOT NULL DEFAULT 0,
    "kit" JSONB NOT NULL DEFAULT '{}',
    "reach" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "solo_progress_pkey" PRIMARY KEY ("user_id", "game"),
    CONSTRAINT "solo_progress_check" CHECK ("earned" >= 0 AND "reach" >= 0)
);

ALTER TABLE "solo_progress" ADD CONSTRAINT "solo_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

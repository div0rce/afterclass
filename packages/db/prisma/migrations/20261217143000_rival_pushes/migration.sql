-- Additive: rival pushes and the weekly campus email (docs/NOTIFICATIONS.md §12). Three nullable
-- columns on "User" (null means on) and two new tables. No existing row changes.
ALTER TABLE "User" ADD COLUMN "rivalEmailOffAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "rivalInboxOffAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "weeklyEmailOffAt" TIMESTAMP(3);

CREATE TABLE "rival_notices" (
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" DATE NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "emailed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rival_notices_pkey" PRIMARY KEY ("user_id","kind","period")
);

CREATE TABLE "rival_runs" (
    "kind" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "period" DATE NOT NULL,
    "finished" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rival_runs_pkey" PRIMARY KEY ("kind","scope","period")
);

ALTER TABLE "rival_notices" ADD CONSTRAINT "rival_notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

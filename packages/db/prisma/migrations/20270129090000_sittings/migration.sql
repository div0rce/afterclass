-- Additive: sittings (docs/ANALYTICS.md §13.9, ADR-0032). One new table; no existing row changes.
-- A sitting is one signed-in player's unbroken time on Afterclass, written once, after it is over,
-- many to an insert. Rows are deleted 30 days after they began and with the account.
CREATE TABLE "sittings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3) NOT NULL,
    "active_ms" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "did" INTEGER NOT NULL DEFAULT 0,
    "reached" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "did_on" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "first_surface" TEXT NOT NULL,
    "last_surface" TEXT NOT NULL,
    "last_did" TEXT,

    CONSTRAINT "sittings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sittings_tenant_id_started_at_idx" ON "sittings"("tenant_id", "started_at");
CREATE INDEX "sittings_user_id_started_at_idx" ON "sittings"("user_id", "started_at");
CREATE INDEX "sittings_started_at_idx" ON "sittings"("started_at");

ALTER TABLE "sittings" ADD CONSTRAINT "sittings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sittings" ADD CONSTRAINT "sittings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

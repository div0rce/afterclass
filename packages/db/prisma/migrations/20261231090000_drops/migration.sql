-- Additive: drops (docs/DROPS.md). Two new tables; no existing table or row changes.
-- A drop is a code at a real place that gives each account of its campus one item while its window is
-- open. A claim is one row per drop and account, and is deleted with the account.
CREATE TABLE "drops" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "placement_id" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT NOT NULL,
    "ended_at" TIMESTAMP(3),
    "ended_by_user_id" TEXT,

    CONSTRAINT "drops_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "drops_window_check" CHECK ("ends_at" > "starts_at"),
    CONSTRAINT "drops_ended_check" CHECK (("ended_at" IS NULL) = ("ended_by_user_id" IS NULL))
);

CREATE TABLE "drop_claims" (
    "drop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drop_claims_pkey" PRIMARY KEY ("drop_id","user_id")
);

CREATE UNIQUE INDEX "drops_code_key" ON "drops"("code");
CREATE INDEX "drops_tenant_id_starts_at_idx" ON "drops"("tenant_id", "starts_at");
CREATE INDEX "drop_claims_user_id_idx" ON "drop_claims"("user_id");

ALTER TABLE "drops" ADD CONSTRAINT "drops_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drops" ADD CONSTRAINT "drops_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "drops" ADD CONSTRAINT "drops_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "sponsor_placements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "drop_claims" ADD CONSTRAINT "drop_claims_drop_id_fkey" FOREIGN KEY ("drop_id") REFERENCES "drops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drop_claims" ADD CONSTRAINT "drop_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

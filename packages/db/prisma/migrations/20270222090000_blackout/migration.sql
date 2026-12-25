-- Blackout (docs/BLACKOUT.md), the launch week's event. A player's pick of which part of campus they
-- light (one per event, never changed), and the event's final result. Each night's lights are counted
-- from accounts and active days that are already stored. Additive.
CREATE TABLE "blackout_sides" (
    "tenant_id" TEXT NOT NULL,
    "first_day" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blackout_sides_pkey" PRIMARY KEY ("tenant_id","first_day","user_id")
);
CREATE INDEX "blackout_sides_user_id_idx" ON "blackout_sides"("user_id");
ALTER TABLE "blackout_sides" ADD CONSTRAINT "blackout_sides_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "blackout_sides" ADD CONSTRAINT "blackout_sides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "blackout_results" (
    "tenant_id" TEXT NOT NULL,
    "first_day" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "settled_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blackout_results_pkey" PRIMARY KEY ("tenant_id","first_day")
);
ALTER TABLE "blackout_results" ADD CONSTRAINT "blackout_results_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

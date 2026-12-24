-- Additive: a shop's plan (docs/SPONSORS.md §14). A shop pays by the month or by the year to keep its
-- discount code in the game; the code is on while the plan is paid. One new table, and the billing
-- check on placements is only widened. No row changes.

ALTER TABLE "sponsor_placements" DROP CONSTRAINT "sponsor_placements_billing_check";
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_billing_check" CHECK ("billing" IN ('free', 'invoice', 'plan'));

-- One plan per shop, started from one campus's desk (tenant_id: where its staff record is kept). `live_until` is the end of the last period Stripe said was paid, written only from
-- Stripe's own view of the subscription; a placement billed by plan serves while it is in the future.
CREATE TABLE "sponsor_plans" (
    "id" TEXT NOT NULL,
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "stripe_subscription_id" TEXT,
    "amount_cents" INTEGER,
    "currency" TEXT,
    "period_end" TIMESTAMP(3),
    "live_until" TIMESTAMP(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "paused_until" TIMESTAMP(3),
    "manage_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sponsor_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sponsor_plans_interval_check" CHECK ("interval" IN ('month', 'year')),
    CONSTRAINT "sponsor_plans_status_check" CHECK ("status" IN ('pending', 'active', 'past_due', 'ended')),
    -- Anything past 'pending' is a subscription Stripe holds.
    CONSTRAINT "sponsor_plans_stripe_check" CHECK ("status" = 'pending' OR "stripe_subscription_id" IS NOT NULL),
    -- Nothing is live that was never paid for.
    CONSTRAINT "sponsor_plans_live_check" CHECK ("live_until" IS NULL OR "stripe_subscription_id" IS NOT NULL),
    CONSTRAINT "sponsor_plans_amount_check" CHECK ("amount_cents" IS NULL OR "amount_cents" > 0),
    -- Only a monthly plan pauses: a year's price already leaves the quiet months out.
    CONSTRAINT "sponsor_plans_pause_check" CHECK ("paused_until" IS NULL OR "interval" = 'month')
);
CREATE UNIQUE INDEX "sponsor_plans_sponsor_id_key" ON "sponsor_plans"("sponsor_id");
CREATE UNIQUE INDEX "sponsor_plans_stripe_subscription_id_key" ON "sponsor_plans"("stripe_subscription_id");
CREATE UNIQUE INDEX "sponsor_plans_manage_hash_key" ON "sponsor_plans"("manage_hash");
ALTER TABLE "sponsor_plans" ADD CONSTRAINT "sponsor_plans_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

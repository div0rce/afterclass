-- Afterclass+ failed-payment recovery (docs/PAYMENTS.md §6a): when the renewal now being retried first
-- failed, and how many reminder emails went out for it. Additive: the previous app ignores both.
ALTER TABLE "plus_subscriptions" ADD COLUMN "past_due_since" TIMESTAMP(3);
ALTER TABLE "plus_subscriptions" ADD COLUMN "reminders_sent" INTEGER NOT NULL DEFAULT 0;

-- A subscription already past due when this ships starts its grace now, not in the past.
UPDATE "plus_subscriptions" SET "past_due_since" = CURRENT_TIMESTAMP WHERE "status" = 'past_due';

CREATE INDEX "plus_subscriptions_past_due_since_idx" ON "plus_subscriptions"("past_due_since");

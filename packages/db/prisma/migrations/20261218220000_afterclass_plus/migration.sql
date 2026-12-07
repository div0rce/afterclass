-- Additive: Afterclass+ (docs/PAYMENTS.md). One nullable column on "User" and two new tables; no
-- existing row or constraint changes.
ALTER TABLE "User" ADD COLUMN "adultAttestedAt" TIMESTAMP(3);

CREATE TABLE "plus_subscriptions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "current_period_start" TIMESTAMP(3) NOT NULL,
    "current_period_end" TIMESTAMP(3) NOT NULL,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "amount_cents" INTEGER,
    "currency" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plus_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "plus_subscriptions_user_id_updated_at_idx" ON "plus_subscriptions"("user_id", "updated_at");
CREATE INDEX "plus_subscriptions_customer_id_idx" ON "plus_subscriptions"("customer_id");

ALTER TABLE "plus_subscriptions" ADD CONSTRAINT "plus_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "stripe_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stripe_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "stripe_events_received_at_idx" ON "stripe_events"("received_at");

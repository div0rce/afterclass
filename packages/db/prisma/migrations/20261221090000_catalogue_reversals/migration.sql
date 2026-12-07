-- Additive: a refund or dispute that reaches the store before its purchase is settled is kept here, so
-- settling it later grants nothing; and a next-check time so the timed pass moves past purchases that
-- are still waiting on Stripe (docs/PAYMENTS.md §11). No existing row, column or constraint changes.

-- AlterTable
ALTER TABLE "catalogue_purchases" ADD COLUMN "check_after" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "catalogue_reversals" (
    "payment_intent_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalogue_reversals_pkey" PRIMARY KEY ("payment_intent_id")
);

ALTER TABLE "catalogue_reversals" ADD CONSTRAINT "catalogue_reversals_reason_known" CHECK ("reason" IN ('refund', 'dispute'));

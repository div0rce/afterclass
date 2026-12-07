-- Additive: the paid catalogue (docs/PAYMENTS.md §11). Two new tables, their indexes and checks; no
-- existing row, column or constraint changes. A drop's stock is the existing `items.max_supply` and
-- `items.sold`, already guarded by `items_supply_not_oversold`.

-- CreateTable
CREATE TABLE "catalogue_purchases" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "live_key" TEXT,
    "session_id" TEXT,
    "payment_intent_id" TEXT,
    "amount_cents" INTEGER,
    "currency" TEXT,
    "hold_until" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoke_reason" TEXT,
    "unrecovered" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalogue_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "season_claims" (
    "user_id" TEXT NOT NULL,
    "season_id" TEXT NOT NULL,
    "track" TEXT NOT NULL,
    "tier" INTEGER NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "season_claims_pkey" PRIMARY KEY ("user_id","season_id","track","tier")
);

-- CreateIndex
CREATE UNIQUE INDEX "catalogue_purchases_live_key_key" ON "catalogue_purchases"("live_key");

-- CreateIndex
CREATE UNIQUE INDEX "catalogue_purchases_session_id_key" ON "catalogue_purchases"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "catalogue_purchases_payment_intent_id_key" ON "catalogue_purchases"("payment_intent_id");

-- CreateIndex
CREATE INDEX "catalogue_purchases_user_id_product_idx" ON "catalogue_purchases"("user_id", "product");

-- CreateIndex
CREATE INDEX "catalogue_purchases_status_hold_until_idx" ON "catalogue_purchases"("status", "hold_until");

-- AddForeignKey
ALTER TABLE "catalogue_purchases" ADD CONSTRAINT "catalogue_purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "season_claims" ADD CONSTRAINT "season_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks: known states only; an expired purchase holds nothing, so it frees its live key.
ALTER TABLE "catalogue_purchases" ADD CONSTRAINT "catalogue_purchases_status_known" CHECK ("status" IN ('pending', 'paid', 'expired', 'revoked'));
ALTER TABLE "catalogue_purchases" ADD CONSTRAINT "catalogue_purchases_live_key_while_live" CHECK (("status" = 'expired') = ("live_key" IS NULL));
ALTER TABLE "catalogue_purchases" ADD CONSTRAINT "catalogue_purchases_unrecovered_nonnegative" CHECK ("unrecovered" >= 0);
ALTER TABLE "season_claims" ADD CONSTRAINT "season_claims_track_known" CHECK ("track" IN ('free', 'paid'));

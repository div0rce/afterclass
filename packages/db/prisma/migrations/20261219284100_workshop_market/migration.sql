-- Additive: the Workshop marketplace (docs/WORKSHOP.md §8, ADR-0014). One new table; no existing
-- table is touched. Tickets never sit here: the sale moves them through ledger_entries.
CREATE TABLE "market_listings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "fee_bps" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "buyer_id" TEXT,
    "fee" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "market_listings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "market_listings_status_check" CHECK ("status" IN ('open', 'frozen', 'sold', 'cancelled')),
    CONSTRAINT "market_listings_price_check" CHECK ("price" > 0),
    CONSTRAINT "market_listings_fee_bps_check" CHECK ("fee_bps" >= 0 AND "fee_bps" <= 10000),
    -- Nobody buys their own listing.
    CONSTRAINT "market_listings_self_trade_check" CHECK ("buyer_id" IS NULL OR "buyer_id" <> "seller_id"),
    -- A sale names its buyer and its fee, and the fee is never more than the price.
    CONSTRAINT "market_listings_sold_check" CHECK ("status" <> 'sold' OR ("buyer_id" IS NOT NULL AND "fee" IS NOT NULL AND "fee" >= 0 AND "fee" <= "price"))
);

CREATE INDEX "market_listings_tenant_id_status_item_id_price_created_at_idx" ON "market_listings"("tenant_id", "status", "item_id", "price", "created_at");
CREATE INDEX "market_listings_seller_id_created_at_idx" ON "market_listings"("seller_id", "created_at");
CREATE INDEX "market_listings_buyer_id_closed_at_idx" ON "market_listings"("buyer_id", "closed_at");

ALTER TABLE "market_listings" ADD CONSTRAINT "market_listings_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "market_listings" ADD CONSTRAINT "market_listings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "market_listings" ADD CONSTRAINT "market_listings_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

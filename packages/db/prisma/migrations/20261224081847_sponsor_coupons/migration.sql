-- Additive: sponsor coupons (docs/SPONSORS.md §8). One nullable column on sponsor_placements, the offer,
-- approved with its placement; one new table of the codes players claimed. Claims and redemptions are
-- counted in daily_counters, which already exists.
ALTER TABLE "sponsor_placements" ADD COLUMN "coupon" TEXT;
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_coupon_check" CHECK ("coupon" IS NULL OR char_length("coupon") BETWEEN 3 AND 80);

CREATE TABLE "sponsor_coupon_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "placement_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL,
    "redeemed_at" TIMESTAMP(3),
    "redeemed_by_user_id" TEXT,
    "redeem_key" TEXT,

    CONSTRAINT "sponsor_coupon_codes_pkey" PRIMARY KEY ("id"),
    -- XXXXX-XXXXX from an alphabet with no 0/O, 1/I/L or U (COUPON_ALPHABET in @quad/core).
    CONSTRAINT "sponsor_coupon_codes_code_check" CHECK ("code" ~ '^[A-HJKMNP-TV-Z2-9]{5}-[A-HJKMNP-TV-Z2-9]{5}$'),
    -- Redeemed means all three are set, together, by the one conditional update that redeems it.
    CONSTRAINT "sponsor_coupon_codes_redeemed_check" CHECK (("redeemed_at" IS NULL) = ("redeem_key" IS NULL) AND ("redeemed_at" IS NULL) = ("redeemed_by_user_id" IS NULL))
);

-- Never the same code twice, across every player and offer.
CREATE UNIQUE INDEX "sponsor_coupon_codes_code_key" ON "sponsor_coupon_codes"("code");
-- One code per player per offer.
CREATE UNIQUE INDEX "sponsor_coupon_codes_placement_id_user_id_key" ON "sponsor_coupon_codes"("placement_id", "user_id");
CREATE INDEX "sponsor_coupon_codes_user_id_idx" ON "sponsor_coupon_codes"("user_id");

ALTER TABLE "sponsor_coupon_codes" ADD CONSTRAINT "sponsor_coupon_codes_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "sponsor_placements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sponsor_coupon_codes" ADD CONSTRAINT "sponsor_coupon_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

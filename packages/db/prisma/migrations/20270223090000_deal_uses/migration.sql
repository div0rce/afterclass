-- A student activates a shop's deal on their own phone (docs/SPONSORS.md §9.1), as often as the shop allows.
-- Additive: how often, on the shop (once a week until staff set what the owner chose; an Afterclass+ member
-- as often as they like, unless the owner set a cap for members), and one new table
-- with a row for each time a deal was used. An offer may also name the least a student has to spend, in
-- cents, shown on the deal and never charged by us. The columns the hand redemption wrote stay as they are.
ALTER TABLE "sponsors" ADD COLUMN "deal_every" TEXT NOT NULL DEFAULT 'week';
ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_deal_every_check" CHECK ("deal_every" IN ('day', 'week', 'month', 'once'));
ALTER TABLE "sponsors" ADD COLUMN "deal_every_plus" TEXT NOT NULL DEFAULT 'any';
ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_deal_every_plus_check" CHECK ("deal_every_plus" IN ('any', 'day', 'week', 'month', 'once'));

ALTER TABLE "sponsor_placements" ADD COLUMN "coupon_min_cents" INTEGER;
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_coupon_min_check" CHECK ("coupon_min_cents" IS NULL OR ("coupon" IS NOT NULL AND "coupon_min_cents" BETWEEN 100 AND 50000));

CREATE TABLE "sponsor_deal_uses" (
    "id" TEXT NOT NULL,
    "code_id" TEXT NOT NULL,
    "sponsor_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL,
    "active_until" TIMESTAMP(3) NOT NULL,
    "screen" TEXT NOT NULL,

    CONSTRAINT "sponsor_deal_uses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sponsor_deal_uses_window_check" CHECK ("active_until" > "used_at")
);

-- The limit itself: one use per player, per shop, per period (its day, week or month, or the one offer).
-- With no limit each use is a period of its own.
CREATE UNIQUE INDEX "sponsor_deal_uses_sponsor_id_user_id_period_key" ON "sponsor_deal_uses"("sponsor_id", "user_id", "period");
CREATE INDEX "sponsor_deal_uses_code_id_idx" ON "sponsor_deal_uses"("code_id");
CREATE INDEX "sponsor_deal_uses_user_id_idx" ON "sponsor_deal_uses"("user_id");

ALTER TABLE "sponsor_deal_uses" ADD CONSTRAINT "sponsor_deal_uses_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "sponsor_coupon_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_deal_uses" ADD CONSTRAINT "sponsor_deal_uses_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sponsor_deal_uses" ADD CONSTRAINT "sponsor_deal_uses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A deal staff had already marked redeemed by hand is a use of that offer, so it is not good again once the
-- offer is over. Its day was counted when it was marked, so no counter moves here.
INSERT INTO "sponsor_deal_uses" ("id", "code_id", "sponsor_id", "user_id", "period", "used_at", "active_until", "screen")
SELECT 'hand:' || c."id", c."id", p."sponsor_id", c."user_id", 'once:' || p."id", c."redeemed_at", c."redeemed_at" + interval '1 millisecond', 'hand'
FROM "sponsor_coupon_codes" c
JOIN "sponsor_placements" p ON p."id" = c."placement_id"
WHERE c."redeemed_at" IS NOT NULL;

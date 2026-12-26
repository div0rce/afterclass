-- Sales a shop's register made with its Afterclass discount (docs/SPONSORS.md §16). Additive: five new tables.
-- A connected register: the owner's sign-in at Square, its tokens encrypted (docs/SECURITY.md §17a).
CREATE TABLE "sponsor_registers" (
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "merchant_id" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "refresh_token" TEXT NOT NULL,
    "token_expires_at" TIMESTAMP(3) NOT NULL,
    "discount_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "state" TEXT NOT NULL DEFAULT 'on',
    "connected_at" TIMESTAMP(3) NOT NULL,
    "read_to" TIMESTAMP(3) NOT NULL,
    "next_read_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sponsor_registers_pkey" PRIMARY KEY ("sponsor_id"),
    CONSTRAINT "sponsor_registers_kind_check" CHECK ("kind" IN ('square')),
    CONSTRAINT "sponsor_registers_state_check" CHECK ("state" IN ('on', 'lost'))
);
-- One account at a register is one shop's: two shops on it would each count the other's sales.
CREATE UNIQUE INDEX "sponsor_registers_kind_merchant_id_key" ON "sponsor_registers"("kind", "merchant_id");
CREATE INDEX "sponsor_registers_next_read_at_idx" ON "sponsor_registers"("next_read_at");

-- One finished order that carried the discount. No customer, card or item: an order id, its campus day, its total.
CREATE TABLE "sponsor_register_sales" (
    "sponsor_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "cents" INTEGER NOT NULL,

    CONSTRAINT "sponsor_register_sales_pkey" PRIMARY KEY ("sponsor_id", "order_id"),
    CONSTRAINT "sponsor_register_sales_cents_check" CHECK ("cents" >= 0)
);
CREATE INDEX "sponsor_register_sales_day_idx" ON "sponsor_register_sales"("day");

-- What came back from one of those orders, by the return that took it back. A return can be read before its
-- order, so nothing here holds it to one; those of orders that are not ours are deleted once reads caught up.
CREATE TABLE "sponsor_register_returns" (
    "sponsor_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "return_id" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,

    CONSTRAINT "sponsor_register_returns_pkey" PRIMARY KEY ("sponsor_id", "order_id", "return_id"),
    CONSTRAINT "sponsor_register_returns_cents_check" CHECK ("cents" >= 0)
);

-- A campus month the register was read for, so a month it sold nothing in is a counted nought.
CREATE TABLE "sponsor_register_months" (
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,

    CONSTRAINT "sponsor_register_months_pkey" PRIMARY KEY ("sponsor_id", "tenant_id", "month"),
    CONSTRAINT "sponsor_register_months_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

-- A month's total the shop read off its own register, typed in by staff.
CREATE TABLE "sponsor_register_totals" (
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "orders" INTEGER NOT NULL,
    "cents" INTEGER NOT NULL,
    "by_user_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sponsor_register_totals_pkey" PRIMARY KEY ("sponsor_id", "tenant_id", "month"),
    CONSTRAINT "sponsor_register_totals_check" CHECK ("orders" >= 0 AND "cents" >= 0 AND "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

ALTER TABLE "sponsor_registers" ADD CONSTRAINT "sponsor_registers_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_register_sales" ADD CONSTRAINT "sponsor_register_sales_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_register_returns" ADD CONSTRAINT "sponsor_register_returns_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_register_months" ADD CONSTRAINT "sponsor_register_months_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_register_totals" ADD CONSTRAINT "sponsor_register_totals_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Additive: what running Afterclass costs a month, as the operator gave it (ADR-0042). One new table: a row
-- each time the costs change, never on a request a player makes. The newest row is the one in use.
CREATE TABLE "shop_costs" (
    "id" TEXT NOT NULL,
    "server" INTEGER NOT NULL,
    "services" INTEGER NOT NULL,
    "tags" INTEGER NOT NULL,
    "help" INTEGER NOT NULL,
    "dues" INTEGER NOT NULL,
    "fee_bps" INTEGER NOT NULL,
    "fee_cents" INTEGER NOT NULL,
    "margin_bps" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shop_costs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shop_costs_amounts_check" CHECK ("server" >= 0 AND "services" >= 0 AND "tags" >= 0 AND "help" >= 0 AND "dues" >= 0 AND "fee_bps" BETWEEN 0 AND 2000 AND "fee_cents" >= 0 AND "margin_bps" >= 0)
);

CREATE INDEX "shop_costs_at_idx" ON "shop_costs"("at");

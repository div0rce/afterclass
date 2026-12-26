-- Additive: a shop's monthly proof (ADR-0041). One new table: a few rows a month, never on a request.
CREATE TABLE "shop_proofs" (
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "views" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "claimed" INTEGER NOT NULL,
    "redeemed" INTEGER NOT NULL,
    "visits" INTEGER NOT NULL,
    "repeats" INTEGER NOT NULL,
    "tapped" INTEGER NOT NULL,
    "set_aside" JSONB NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shop_proofs_pkey" PRIMARY KEY ("sponsor_id", "tenant_id", "month"),
    CONSTRAINT "shop_proofs_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "shop_proofs_counts_check" CHECK ("views" >= 0 AND "clicks" >= 0 AND "claimed" >= 0 AND "redeemed" >= 0 AND "visits" >= 0 AND "repeats" BETWEEN 0 AND "visits" AND "tapped" BETWEEN 0 AND "visits")
);

CREATE INDEX "shop_proofs_month_idx" ON "shop_proofs"("month");

ALTER TABLE "shop_proofs" ADD CONSTRAINT "shop_proofs_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

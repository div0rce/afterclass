-- Additive: sponsored feed cards, shop invoices and shop visits (docs/SPONSORS.md §11 to §13,
-- docs/FEED.md §11). New columns are nullable or have a default, the slot check is only widened, and
-- two tables are new. No row changes: every placement that exists is 'free' and stays as it was.

-- A third slot: a card in the feed's fixed sponsor slots.
ALTER TABLE "sponsor_placements" DROP CONSTRAINT "sponsor_placements_slot_check";
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_slot_check" CHECK ("slot" IN ('game', 'event', 'feed'));

-- The shares a feed placement bought: the rotation is in proportion to them.
ALTER TABLE "sponsor_placements" ADD COLUMN "weight" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_weight_check" CHECK ("weight" BETWEEN 1 AND 10);

-- How a placement is paid for. An invoiced one is live only once Stripe's signed paid event set paid_at.
ALTER TABLE "sponsor_placements" ADD COLUMN "billing" TEXT NOT NULL DEFAULT 'free';
ALTER TABLE "sponsor_placements" ADD COLUMN "invoice_id" TEXT;
ALTER TABLE "sponsor_placements" ADD COLUMN "paid_at" TIMESTAMP(3);
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_billing_check" CHECK ("billing" IN ('free', 'invoice'));
-- Only an invoiced placement is ever billed or paid, and paid means it is on an invoice.
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_paid_check" CHECK (("billing" = 'invoice' OR ("invoice_id" IS NULL AND "paid_at" IS NULL)) AND ("paid_at" IS NULL OR "invoice_id" IS NOT NULL));

ALTER TABLE "sponsors" ADD COLUMN "stripe_customer_id" TEXT;
CREATE UNIQUE INDEX "sponsors_stripe_customer_id_key" ON "sponsors"("stripe_customer_id");

CREATE TABLE "sponsor_invoices" (
    "id" TEXT NOT NULL,
    "sponsor_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "memo" TEXT NOT NULL,
    "due_days" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'creating',
    "stripe_invoice_id" TEXT,
    "hosted_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "sponsor_invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sponsor_invoices_status_check" CHECK ("status" IN ('creating', 'open', 'paid', 'void', 'uncollectible')),
    -- $1 to $100,000, in cents: real money, never zero.
    CONSTRAINT "sponsor_invoices_amount_check" CHECK ("amount_cents" BETWEEN 100 AND 10000000),
    CONSTRAINT "sponsor_invoices_due_check" CHECK ("due_days" BETWEEN 1 AND 90),
    -- Paid has its time, and nothing else has one.
    CONSTRAINT "sponsor_invoices_paid_check" CHECK (("status" = 'paid') = ("paid_at" IS NOT NULL)),
    -- Anything past 'creating' is an invoice Stripe holds.
    CONSTRAINT "sponsor_invoices_stripe_check" CHECK ("status" = 'creating' OR "stripe_invoice_id" IS NOT NULL)
);
CREATE UNIQUE INDEX "sponsor_invoices_stripe_invoice_id_key" ON "sponsor_invoices"("stripe_invoice_id");
CREATE INDEX "sponsor_invoices_sponsor_id_idx" ON "sponsor_invoices"("sponsor_id");
ALTER TABLE "sponsor_invoices" ADD CONSTRAINT "sponsor_invoices_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sponsor_placements" ADD CONSTRAINT "sponsor_placements_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sponsor_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One sponsored card served to one player in one sponsor slot of one campus day. It keeps the card the
-- same on a reload and holds the cap of two showings of one sponsor a day. Deleted with the account.
CREATE TABLE "sponsor_shows" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "spot" INTEGER NOT NULL,
    "placement_id" TEXT NOT NULL,
    "sponsor_id" TEXT NOT NULL,
    "served_at" TIMESTAMP(3) NOT NULL,
    "shown_at" TIMESTAMP(3),

    CONSTRAINT "sponsor_shows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sponsor_shows_spot_check" CHECK ("spot" >= 0)
);
CREATE UNIQUE INDEX "sponsor_shows_user_id_day_spot_key" ON "sponsor_shows"("user_id", "day", "spot");
CREATE INDEX "sponsor_shows_served_at_idx" ON "sponsor_shows"("served_at");
ALTER TABLE "sponsor_shows" ADD CONSTRAINT "sponsor_shows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sponsor_shows" ADD CONSTRAINT "sponsor_shows_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "sponsor_placements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The shop a drop sits at. Its claims are that shop's verified visits in the shop report.
ALTER TABLE "drops" ADD COLUMN "sponsor_id" TEXT;
CREATE INDEX "drops_sponsor_id_idx" ON "drops"("sponsor_id");
ALTER TABLE "drops" ADD CONSTRAINT "drops_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "sponsors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

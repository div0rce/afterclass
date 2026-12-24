-- Additive: when an account was deleted (docs/PRIVACY.md §6). One nullable column; no existing row
-- changes. A deleted account's row stays, emptied, with status `deleted` and this time.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
-- The Afterclass+ Checkout Session a player opened last ("cs_..."), so deleting the account can close
-- it with Stripe before it is paid. Nullable; no existing row changes.
ALTER TABLE "User" ADD COLUMN "plusCheckoutId" TEXT;

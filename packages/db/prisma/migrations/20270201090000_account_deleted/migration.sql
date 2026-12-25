-- Additive: when an account was deleted (docs/PRIVACY.md §6). One nullable column; no existing row
-- changes. A deleted account's row stays, emptied, with status `deleted` and this time.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
-- Every Afterclass+ Checkout Session a player opened ("cs_..."), so deleting the account can close
-- each with Stripe before it is paid. Empty for every existing row.
ALTER TABLE "User" ADD COLUMN "plusCheckoutIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

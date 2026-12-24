-- Additive: when an account was deleted (docs/PRIVACY.md §6). One nullable column; no existing row
-- changes. A deleted account's row stays, emptied, with status `deleted` and this time.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);

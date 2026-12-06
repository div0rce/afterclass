-- Additive: load-test accounts (docs/TESTING.md "Synthetic accounts"). Every existing account is a
-- real one, so the default is false. A constant default is a catalogue change on Postgres 11+, not a
-- table rewrite, and a build that predates the column never reads or writes it.
ALTER TABLE "User" ADD COLUMN "isSynthetic" BOOLEAN NOT NULL DEFAULT false;

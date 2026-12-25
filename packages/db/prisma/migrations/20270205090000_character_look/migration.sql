-- The character a player made (docs/CHARACTER.md §2): one short string of picks, checked by the server
-- before it is written. Null until they make one; until then they are drawn as a starting character.
-- Additive: every existing row keeps working with no backfill.
ALTER TABLE "User" ADD COLUMN "look" TEXT;

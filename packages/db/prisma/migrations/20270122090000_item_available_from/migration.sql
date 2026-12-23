-- A piece can go on sale on a day, as it can come off on one (docs/ROOM.md §9a: a party's pieces).
-- Additive: null means on sale already, which is every item so far.
ALTER TABLE "items" ADD COLUMN "available_from" TIMESTAMP(3);

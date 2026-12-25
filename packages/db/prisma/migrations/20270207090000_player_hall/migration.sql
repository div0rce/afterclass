-- The hall a player said they live in (docs/ROOM.md §2b, ADR-0035): an id from the campus's own list,
-- checked by the server before it is written, or 'none' when they would rather not say. Null until
-- they are asked. The hall and nothing closer: no floor, no room number, no address.
-- Additive: every existing row keeps working with no backfill.
ALTER TABLE "User" ADD COLUMN "hall" TEXT;

-- A piece on the floor or the loft stands on quarters of a tile and faces one of four ways
-- (docs/ROOM.md §2, §5). `x` and `y` stay the whole tile, so every room already furnished is where it
-- was and an older app still reads it; the new columns say how far past that tile and which way round.
-- Additive.
ALTER TABLE "room_placements" ADD COLUMN "sub_x" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "room_placements" ADD COLUMN "sub_y" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "room_placements" ADD COLUMN "turn" SMALLINT NOT NULL DEFAULT 0;

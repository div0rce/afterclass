-- The floor a friend's room has in a player's building (docs/ROOM.md §2a): one floor per friend, given
-- once and kept while they are friends, so the room is found where it was the day before. Additive.
CREATE TABLE "room_floors" (
    "user_id" TEXT NOT NULL,
    "friend_user_id" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_floors_pkey" PRIMARY KEY ("user_id","friend_user_id")
);

CREATE UNIQUE INDEX "room_floors_user_id_floor_key" ON "room_floors"("user_id", "floor");

CREATE INDEX "room_floors_friend_user_id_idx" ON "room_floors"("friend_user_id");

ALTER TABLE "room_floors" ADD CONSTRAINT "room_floors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "room_floors" ADD CONSTRAINT "room_floors_friend_user_id_fkey" FOREIGN KEY ("friend_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

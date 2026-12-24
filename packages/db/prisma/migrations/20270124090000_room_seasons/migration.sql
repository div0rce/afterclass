-- A piece can go on sale on a day, as it can come off on one (docs/ROOM.md §9a: a party's pieces).
-- Additive: null means on sale already, which is every item so far.
ALTER TABLE "items" ADD COLUMN "available_from" TIMESTAMP(3);

-- Room of the week (docs/ROOM.md §9b): the owner's opt-in, and the one pick per campus and week.
ALTER TABLE "rooms" ADD COLUMN "showcase" BOOLEAN NOT NULL DEFAULT false;

-- When the owner's own third piece went up (docs/ROOM.md §10: the hit bar's "room setup"). Null: not yet.
ALTER TABLE "rooms" ADD COLUMN "setup_at" TIMESTAMP(3);

CREATE TABLE "room_weeks" (
    "tenant_id" TEXT NOT NULL,
    "week" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_weeks_pkey" PRIMARY KEY ("tenant_id","week")
);

CREATE INDEX "room_weeks_room_id_idx" ON "room_weeks"("room_id");

ALTER TABLE "room_weeks" ADD CONSTRAINT "room_weeks_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A room kept at the end of its term (docs/ROOM.md §9c): one per player and term.
CREATE TABLE "room_snapshots" (
    "id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "picture" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "room_snapshots_room_id_idx" ON "room_snapshots"("room_id");

CREATE UNIQUE INDEX "room_snapshots_user_id_term_key" ON "room_snapshots"("user_id", "term");

ALTER TABLE "room_snapshots" ADD CONSTRAINT "room_snapshots_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The wall of a kept room, as rows: a visitor's stamp is deleted with their account, as the live one is.
CREATE TABLE "room_snapshot_stamps" (
    "snapshot_id" TEXT NOT NULL,
    "visitor_user_id" TEXT NOT NULL,
    "stamp" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_snapshot_stamps_pkey" PRIMARY KEY ("snapshot_id","visitor_user_id")
);

CREATE INDEX "room_snapshot_stamps_visitor_user_id_idx" ON "room_snapshot_stamps"("visitor_user_id");

ALTER TABLE "room_snapshot_stamps" ADD CONSTRAINT "room_snapshot_stamps_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "room_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "room_snapshot_stamps" ADD CONSTRAINT "room_snapshot_stamps_visitor_user_id_fkey" FOREIGN KEY ("visitor_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

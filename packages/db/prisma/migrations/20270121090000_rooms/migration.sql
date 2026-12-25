-- Additive: the room (docs/ROOM.md). Five new tables; no existing table or row changes.
-- A room belongs to one player for one term. What stands in it must be in that player's inventory
-- (the composite key), so a piece that leaves the inventory leaves the room. Every table is deleted
-- with the account.
CREATE TABLE "rooms" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "entry" TEXT NOT NULL DEFAULT 'friends',
    "floor_item_id" TEXT,
    "wallpaper_item_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rooms_entry_check" CHECK ("entry" IN ('friends', 'campus', 'nobody'))
);

CREATE TABLE "room_placements" (
    "room_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "placed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_placements_pkey" PRIMARY KEY ("room_id","item_id"),
    CONSTRAINT "room_placements_surface_check" CHECK ("surface" IN ('floor', 'wall', 'loft', 'board')),
    CONSTRAINT "room_placements_spot_check" CHECK ("x" >= 0 AND "y" >= 0)
);

CREATE TABLE "room_stamps" (
    "room_id" TEXT NOT NULL,
    "visitor_user_id" TEXT NOT NULL,
    "stamp" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_stamps_pkey" PRIMARY KEY ("room_id","visitor_user_id")
);

CREATE TABLE "room_visits" (
    "room_id" TEXT NOT NULL,
    "visitor_user_id" TEXT NOT NULL,
    "first_at" TIMESTAMP(3) NOT NULL,
    "last_at" TIMESTAMP(3) NOT NULL,
    "visits" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "room_visits_pkey" PRIMARY KEY ("room_id","visitor_user_id")
);

CREATE TABLE "room_loans" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "expansion" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "paid" INTEGER NOT NULL DEFAULT 0,
    "taken_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "room_loans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "room_loans_expansion_check" CHECK ("expansion" IN ('loft', 'nook')),
    CONSTRAINT "room_loans_paid_check" CHECK ("amount" > 0 AND "paid" >= 0 AND "paid" <= "amount")
);

CREATE UNIQUE INDEX "rooms_user_id_term_key" ON "rooms"("user_id", "term");
CREATE INDEX "rooms_tenant_id_idx" ON "rooms"("tenant_id");
CREATE INDEX "room_placements_user_id_item_id_idx" ON "room_placements"("user_id", "item_id");
CREATE INDEX "room_visits_room_id_last_at_idx" ON "room_visits"("room_id", "last_at");
CREATE UNIQUE INDEX "room_loans_user_id_expansion_key" ON "room_loans"("user_id", "expansion");

ALTER TABLE "rooms" ADD CONSTRAINT "rooms_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_placements" ADD CONSTRAINT "room_placements_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_placements" ADD CONSTRAINT "room_placements_user_id_item_id_fkey" FOREIGN KEY ("user_id", "item_id") REFERENCES "inventory_items"("user_id", "item_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_stamps" ADD CONSTRAINT "room_stamps_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_stamps" ADD CONSTRAINT "room_stamps_visitor_user_id_fkey" FOREIGN KEY ("visitor_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_visitor_user_id_fkey" FOREIGN KEY ("visitor_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_loans" ADD CONSTRAINT "room_loans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Additive: the household (docs/HOUSEHOLD.md). New tables only; no existing row changes.
-- Who lives together, their chores and the days they came round, the photos of them (deleted after seven
-- days), the shopping list, who paid what, and what stands in their shared room.
-- CreateTable
CREATE TABLE "households" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "made_on" TEXT,
    "dealt_week" INTEGER,
    "buff_until" TIMESTAMP(3),
    "buff_percent" INTEGER NOT NULL DEFAULT 0,
    "buff_week" INTEGER,
    "three_at" TIMESTAMP(3),

    CONSTRAINT "households_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_members" (
    "user_id" TEXT NOT NULL,
    "household_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL,
    "buff_rest" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "household_members_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "household_invites" (
    "household_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "declined_at" TIMESTAMP(3),

    CONSTRAINT "household_invites_pkey" PRIMARY KEY ("household_id","user_id")
);

-- CreateTable
CREATE TABLE "household_chores" (
    "id" TEXT NOT NULL,
    "household_id" TEXT NOT NULL,
    "common" TEXT,
    "name" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_chores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_turns" (
    "id" TEXT NOT NULL,
    "household_id" TEXT NOT NULL,
    "chore_id" TEXT,
    "common" TEXT,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "user_id" TEXT,
    "done_at" TIMESTAMP(3),
    "swap_for_id" TEXT,
    "swap_by_id" TEXT,

    CONSTRAINT "household_turns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_helpers" (
    "turn_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "household_helpers_pkey" PRIMARY KEY ("turn_id","user_id")
);

-- CreateTable
CREATE TABLE "household_photos" (
    "id" TEXT NOT NULL,
    "turn_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,
    "says" TEXT,

    CONSTRAINT "household_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_thumbs" (
    "photo_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "household_thumbs_pkey" PRIMARY KEY ("photo_id","user_id")
);

-- CreateTable
CREATE TABLE "household_groceries" (
    "id" TEXT NOT NULL,
    "household_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL,
    "got_at" TIMESTAMP(3),
    "got_on" TEXT,

    CONSTRAINT "household_groceries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_costs" (
    "id" TEXT NOT NULL,
    "household_id" TEXT NOT NULL,
    "paid_by_id" TEXT NOT NULL,
    "added_by_id" TEXT,
    "what" TEXT NOT NULL,
    "jar" TEXT,
    "cents" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_shares" (
    "cost_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,

    CONSTRAINT "household_shares_pkey" PRIMARY KEY ("cost_id","user_id")
);

-- CreateTable
CREATE TABLE "household_jars" (
    "household_id" TEXT NOT NULL,
    "jar" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,

    CONSTRAINT "household_jars_pkey" PRIMARY KEY ("household_id","jar")
);

-- CreateTable
CREATE TABLE "household_pieces" (
    "user_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "sub_x" SMALLINT NOT NULL DEFAULT 0,
    "sub_y" SMALLINT NOT NULL DEFAULT 0,
    "turn" SMALLINT NOT NULL DEFAULT 0,
    "placed_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_pieces_pkey" PRIMARY KEY ("user_id","item_id")
);

-- CreateIndex
CREATE INDEX "households_tenant_id_idx" ON "households"("tenant_id");

-- CreateIndex
CREATE INDEX "household_members_household_id_idx" ON "household_members"("household_id");

-- CreateIndex
CREATE INDEX "household_invites_user_id_idx" ON "household_invites"("user_id");

-- CreateIndex
CREATE INDEX "household_invites_by_user_id_idx" ON "household_invites"("by_user_id");

-- CreateIndex
CREATE INDEX "household_chores_household_id_idx" ON "household_chores"("household_id");

-- CreateIndex
CREATE INDEX "household_turns_household_id_week_idx" ON "household_turns"("household_id", "week");

-- CreateIndex
CREATE INDEX "household_turns_chore_id_idx" ON "household_turns"("chore_id");

-- CreateIndex
CREATE INDEX "household_turns_user_id_idx" ON "household_turns"("user_id");

-- CreateIndex
CREATE INDEX "household_turns_swap_by_id_idx" ON "household_turns"("swap_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_turns_household_id_day_name_key_key" ON "household_turns"("household_id", "day", "name_key");

-- CreateIndex
CREATE INDEX "household_helpers_user_id_idx" ON "household_helpers"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_photos_turn_id_key" ON "household_photos"("turn_id");

-- CreateIndex
CREATE INDEX "household_photos_user_id_idx" ON "household_photos"("user_id");

-- CreateIndex
CREATE INDEX "household_photos_taken_at_idx" ON "household_photos"("taken_at");

-- CreateIndex
CREATE INDEX "household_thumbs_user_id_idx" ON "household_thumbs"("user_id");

-- CreateIndex
CREATE INDEX "household_groceries_household_id_got_at_idx" ON "household_groceries"("household_id", "got_at");

-- CreateIndex
CREATE INDEX "household_groceries_user_id_idx" ON "household_groceries"("user_id");

-- CreateIndex
CREATE INDEX "household_costs_household_id_day_idx" ON "household_costs"("household_id", "day");

-- CreateIndex
CREATE INDEX "household_costs_paid_by_id_idx" ON "household_costs"("paid_by_id");

-- CreateIndex
CREATE INDEX "household_costs_added_by_id_idx" ON "household_costs"("added_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_costs_household_id_key_key" ON "household_costs"("household_id", "key");

-- CreateIndex
CREATE INDEX "household_shares_user_id_idx" ON "household_shares"("user_id");

-- AddForeignKey
ALTER TABLE "households" ADD CONSTRAINT "households_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invites" ADD CONSTRAINT "household_invites_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invites" ADD CONSTRAINT "household_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invites" ADD CONSTRAINT "household_invites_by_user_id_fkey" FOREIGN KEY ("by_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_chores" ADD CONSTRAINT "household_chores_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_turns" ADD CONSTRAINT "household_turns_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_turns" ADD CONSTRAINT "household_turns_chore_id_fkey" FOREIGN KEY ("chore_id") REFERENCES "household_chores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_turns" ADD CONSTRAINT "household_turns_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_turns" ADD CONSTRAINT "household_turns_swap_by_id_fkey" FOREIGN KEY ("swap_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_helpers" ADD CONSTRAINT "household_helpers_turn_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "household_turns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_helpers" ADD CONSTRAINT "household_helpers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_photos" ADD CONSTRAINT "household_photos_turn_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "household_turns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_photos" ADD CONSTRAINT "household_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "household_members"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_thumbs" ADD CONSTRAINT "household_thumbs_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "household_photos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_thumbs" ADD CONSTRAINT "household_thumbs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "household_members"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_groceries" ADD CONSTRAINT "household_groceries_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_groceries" ADD CONSTRAINT "household_groceries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_costs" ADD CONSTRAINT "household_costs_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_costs" ADD CONSTRAINT "household_costs_paid_by_id_fkey" FOREIGN KEY ("paid_by_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_costs" ADD CONSTRAINT "household_costs_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_shares" ADD CONSTRAINT "household_shares_cost_id_fkey" FOREIGN KEY ("cost_id") REFERENCES "household_costs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_shares" ADD CONSTRAINT "household_shares_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_jars" ADD CONSTRAINT "household_jars_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_pieces" ADD CONSTRAINT "household_pieces_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "household_members"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_pieces" ADD CONSTRAINT "household_pieces_user_id_item_id_fkey" FOREIGN KEY ("user_id", "item_id") REFERENCES "inventory_items"("user_id", "item_id") ON DELETE CASCADE ON UPDATE CASCADE;


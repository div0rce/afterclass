-- Additive: party rooms (docs/PARTY.md). Two new tables; no existing table or row changes.
-- A room is found by its code while it is open. A closed room keeps its row and gives the code back.
CREATE TABLE "party_rooms" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "state" JSONB NOT NULL DEFAULT '{}',
    "seq" INTEGER NOT NULL DEFAULT 0,
    "deadline_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "touched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "party_rooms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "party_members" (
    "room_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "party_members_pkey" PRIMARY KEY ("room_id","user_id")
);

CREATE INDEX "party_rooms_code_idx" ON "party_rooms"("code");

CREATE INDEX "party_rooms_closed_at_deadline_at_idx" ON "party_rooms"("closed_at", "deadline_at");

CREATE INDEX "party_rooms_closed_at_touched_at_idx" ON "party_rooms"("closed_at", "touched_at");

-- One open room per code. Prisma's schema cannot say "where", so this index lives here only.
CREATE UNIQUE INDEX "party_rooms_open_code_key" ON "party_rooms"("code") WHERE "closed_at" IS NULL;

CREATE INDEX "party_members_user_id_idx" ON "party_members"("user_id");

ALTER TABLE "party_rooms" ADD CONSTRAINT "party_rooms_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "party_members" ADD CONSTRAINT "party_members_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "party_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "party_members" ADD CONSTRAINT "party_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

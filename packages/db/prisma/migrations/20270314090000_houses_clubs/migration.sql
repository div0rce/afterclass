-- Additive: houses, clubs and the hall race (ADR-0056, docs/HOUSE.md, docs/CLUBS.md). A crew gains the mark staff
-- gave it and whether its door is on; five new tables hold runs at a house, each player's standing with one, what
-- clubs have on, who said Going, and who chose to count for their hall.
-- AlterTable
ALTER TABLE "guilds" ADD COLUMN     "door_open" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'crew',
ADD COLUMN     "kind_asked" TEXT,
ADD COLUMN     "kind_asked_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "house_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "house" TEXT NOT NULL,
    "guild_id" TEXT,
    "guard_user_id" TEXT,
    "run" JSONB NOT NULL,
    "by_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "result" TEXT,
    "score" INTEGER,

    CONSTRAINT "house_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "house_marks" (
    "user_id" TEXT NOT NULL,
    "house" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "best" INTEGER NOT NULL DEFAULT 0,
    "got_in" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "house_marks_pkey" PRIMARY KEY ("user_id","house")
);

-- CreateTable
CREATE TABLE "club_events" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "picture" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'live',
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_replies" (
    "event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_replies_pkey" PRIMARY KEY ("event_id","user_id")
);

-- CreateTable
CREATE TABLE "hall_counts" (
    "user_id" TEXT NOT NULL,
    "first_day" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hall_counts_pkey" PRIMARY KEY ("user_id","first_day")
);

-- CreateIndex
CREATE INDEX "house_runs_tenant_id_house_ended_at_idx" ON "house_runs"("tenant_id", "house", "ended_at");

-- CreateIndex
CREATE INDEX "house_runs_guild_id_ended_at_idx" ON "house_runs"("guild_id", "ended_at");

-- CreateIndex
CREATE INDEX "house_runs_guard_user_id_ended_at_idx" ON "house_runs"("guard_user_id", "ended_at");

-- CreateIndex
CREATE INDEX "house_runs_ended_at_idx" ON "house_runs"("ended_at");

-- CreateIndex
CREATE INDEX "club_events_tenant_id_starts_at_idx" ON "club_events"("tenant_id", "starts_at");

-- CreateIndex
CREATE INDEX "club_events_guild_id_starts_at_idx" ON "club_events"("guild_id", "starts_at");

-- CreateIndex
CREATE INDEX "club_replies_user_id_idx" ON "club_replies"("user_id");

-- CreateIndex
CREATE INDEX "hall_counts_tenant_id_first_day_idx" ON "hall_counts"("tenant_id", "first_day");

-- AddForeignKey
ALTER TABLE "house_runs" ADD CONSTRAINT "house_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_runs" ADD CONSTRAINT "house_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_runs" ADD CONSTRAINT "house_runs_guard_user_id_fkey" FOREIGN KEY ("guard_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_runs" ADD CONSTRAINT "house_runs_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_marks" ADD CONSTRAINT "house_marks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_marks" ADD CONSTRAINT "house_marks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_replies" ADD CONSTRAINT "club_replies_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "club_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_replies" ADD CONSTRAINT "club_replies_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_counts" ADD CONSTRAINT "hall_counts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_counts" ADD CONSTRAINT "hall_counts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A player is at one house at a time.
CREATE UNIQUE INDEX "house_runs_one_live_key" ON "house_runs"("user_id") WHERE "ended_at" IS NULL;

ALTER TABLE "guilds" ADD CONSTRAINT "guilds_kind_check" CHECK ("kind" IN ('crew', 'club', 'house') AND ("kind_asked" IS NULL OR "kind_asked" IN ('club', 'house')));
ALTER TABLE "house_runs" ADD CONSTRAINT "house_runs_result_check" CHECK (("ended_at" IS NULL) = ("result" IS NULL) AND ("result" IS NULL OR "result" IN ('in', 'caught', 'slow')));
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_status_check" CHECK ("status" IN ('live', 'cancelled', 'removed'));
ALTER TABLE "hall_counts" ADD CONSTRAINT "hall_counts_first_day_check" CHECK ("first_day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

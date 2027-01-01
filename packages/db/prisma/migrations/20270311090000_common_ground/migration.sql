-- Additive: Common Ground (ADR-0053). Three new tables: where each player is in the game, the camps two
-- players share, and each camp's finished days.
CREATE TABLE "ground_lives" (
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "camp_id" TEXT,
    "run_id" TEXT,
    "pack" JSONB,
    "ending" JSONB,
    "best" INTEGER NOT NULL DEFAULT 0,
    "waiting_since" TIMESTAMP(3),
    "seen_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ground_lives_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "ground_lives_status_check" CHECK ("status" IN ('idle', 'waiting', 'camp', 'over')),
    CONSTRAINT "ground_lives_best_check" CHECK ("best" >= 0)
);

CREATE TABLE "ground_camps" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "seat_a" TEXT,
    "seat_b" TEXT,
    "state" JSONB NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "ground_camps_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ground_camps_seats_check" CHECK ("seat_a" IS NULL OR "seat_b" IS NULL OR "seat_a" <> "seat_b")
);

CREATE TABLE "ground_days" (
    "camp_id" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "record" JSONB NOT NULL,

    CONSTRAINT "ground_days_pkey" PRIMARY KEY ("camp_id", "day")
);

CREATE INDEX "ground_lives_tenant_id_status_waiting_since_idx" ON "ground_lives"("tenant_id", "status", "waiting_since");
CREATE INDEX "ground_lives_status_updated_at_idx" ON "ground_lives"("status", "updated_at");
CREATE INDEX "ground_camps_seat_a_idx" ON "ground_camps"("seat_a");
CREATE INDEX "ground_camps_seat_b_idx" ON "ground_camps"("seat_b");
CREATE INDEX "ground_camps_ended_at_idx" ON "ground_camps"("ended_at");

ALTER TABLE "ground_lives" ADD CONSTRAINT "ground_lives_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ground_lives" ADD CONSTRAINT "ground_lives_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ground_camps" ADD CONSTRAINT "ground_camps_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ground_camps" ADD CONSTRAINT "ground_camps_seat_a_fkey" FOREIGN KEY ("seat_a") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ground_camps" ADD CONSTRAINT "ground_camps_seat_b_fkey" FOREIGN KEY ("seat_b") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ground_days" ADD CONSTRAINT "ground_days_camp_id_fkey" FOREIGN KEY ("camp_id") REFERENCES "ground_camps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

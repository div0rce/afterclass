-- Additive: Quad's arcade gameplay (ADR-0012, docs/GAMEPLAY.md). Six new tables and nothing else:
-- per-tenant rule overrides, each player's battery and power-ups per canvas, shields, the record of
-- power-ups spent, stored events, and the director's decisions. No existing table, row or column is
-- touched; a player with no state row has a full battery, so nothing needs backfilling.

-- CreateTable
CREATE TABLE "quad_rules" (
    "tenant_id" TEXT NOT NULL,
    "overrides" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quad_rules_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "quad_player_state" (
    "canvas_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "charges" INTEGER NOT NULL,
    "refill_started_at" TIMESTAMP(3),
    "placements" INTEGER NOT NULL DEFAULT 0,
    "powerups" TEXT[],
    "free_at" TIMESTAMP(3),
    "supply_event_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quad_player_state_pkey" PRIMARY KEY ("canvas_id","user_id")
);

-- CreateTable
CREATE TABLE "quad_shields" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "w" INTEGER NOT NULL,
    "h" INTEGER NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quad_shields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quad_powerup_uses" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "detail" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quad_powerup_uses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quad_events" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "announced_at" TIMESTAMP(3) NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "params" JSONB NOT NULL,
    "zone_x" INTEGER,
    "zone_y" INTEGER,
    "zone_w" INTEGER,
    "zone_h" INTEGER,
    "major" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "not_before" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quad_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quad_director_decisions" (
    "canvas_id" TEXT NOT NULL,
    "minute" TIMESTAMP(3) NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fired" TEXT,
    "reason" TEXT NOT NULL,
    "inputs" JSONB NOT NULL,
    "event_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quad_director_decisions_pkey" PRIMARY KEY ("canvas_id","minute")
);

-- CreateIndex
CREATE INDEX "quad_player_state_canvas_id_refill_started_at_idx" ON "quad_player_state"("canvas_id", "refill_started_at");

-- CreateIndex
CREATE INDEX "quad_shields_canvas_id_ends_at_idx" ON "quad_shields"("canvas_id", "ends_at");

-- CreateIndex
CREATE INDEX "quad_powerup_uses_canvas_id_created_at_idx" ON "quad_powerup_uses"("canvas_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "quad_powerup_uses_tenant_id_idempotency_key_key" ON "quad_powerup_uses"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "quad_events_canvas_id_ends_at_idx" ON "quad_events"("canvas_id", "ends_at");

-- AddForeignKey
ALTER TABLE "quad_rules" ADD CONSTRAINT "quad_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_player_state" ADD CONSTRAINT "quad_player_state_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_player_state" ADD CONSTRAINT "quad_player_state_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_shields" ADD CONSTRAINT "quad_shields_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_shields" ADD CONSTRAINT "quad_shields_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_powerup_uses" ADD CONSTRAINT "quad_powerup_uses_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_powerup_uses" ADD CONSTRAINT "quad_powerup_uses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_events" ADD CONSTRAINT "quad_events_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quad_director_decisions" ADD CONSTRAINT "quad_director_decisions_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "Canvas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

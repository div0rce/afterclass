-- AlterTable
ALTER TABLE "User" ADD COLUMN     "activityVisibility" TEXT NOT NULL DEFAULT 'friends',
ADD COLUMN     "bio" TEXT,
ADD COLUMN     "friendRequestPolicy" TEXT NOT NULL DEFAULT 'everyone',
ADD COLUMN     "handleKey" TEXT,
ADD COLUMN     "onboardedAt" TIMESTAMP(3),
ADD COLUMN     "phoneE164" TEXT,
ADD COLUMN     "phoneVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "profileVisibility" TEXT NOT NULL DEFAULT 'public',
ADD COLUMN     "referralCode" TEXT,
ADD COLUMN     "releaseEmailOptInAt" TIMESTAMP(3),
ADD COLUMN     "smsMarketingConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "guilds" ADD COLUMN     "emblem" JSONB,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active',
ADD COLUMN     "tag" TEXT,
ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'public';

-- CreateTable
CREATE TABLE "wallets" (
    "user_id" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "lifetime_earned" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "memo" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "rarity" TEXT NOT NULL DEFAULT 'common',
    "price" INTEGER,
    "game_id" TEXT,
    "source" TEXT NOT NULL DEFAULT 'catalog',
    "art" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "available_until" TIMESTAMP(3),
    "max_supply" INTEGER,
    "sold" INTEGER NOT NULL DEFAULT 0,
    "creator_user_id" TEXT,
    "tenant_id" TEXT,
    "reviewed_by_user_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ref_id" TEXT,
    "acquired_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipped_items" (
    "user_id" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipped_items_pkey" PRIMARY KEY ("user_id","slot")
);

-- CreateTable
CREATE TABLE "user_achievements" (
    "user_id" TEXT NOT NULL,
    "achievement_id" TEXT NOT NULL,
    "unlocked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_achievements_pkey" PRIMARY KEY ("user_id","achievement_id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocks" (
    "blocker_user_id" TEXT NOT NULL,
    "blocked_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blocks_pkey" PRIMARY KEY ("blocker_user_id","blocked_user_id")
);

-- CreateTable
CREATE TABLE "guild_members" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guild_requests" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "actor_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "guild_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guild_events" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "actor_user_id" TEXT,
    "target_user_id" TEXT,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_referrals" (
    "id" TEXT NOT NULL,
    "referrer_user_id" TEXT NOT NULL,
    "referred_user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "game_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qualified_at" TIMESTAMP(3),

    CONSTRAINT "platform_referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_referrals" (
    "id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "referrer_user_id" TEXT NOT NULL,
    "referred_user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qualified_at" TIMESTAMP(3),

    CONSTRAINT "game_referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_participation" (
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "first_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_participation_pkey" PRIMARY KEY ("user_id","game_id","instance_id")
);

-- CreateTable
CREATE TABLE "game_buffs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "source_key" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_buffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutorial_completions" (
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "tutorial_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "completed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutorial_completions_pkey" PRIMARY KEY ("user_id","game_id","tutorial_id","version")
);

-- CreateTable
CREATE TABLE "leaderboard_exclusions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "board_id" TEXT NOT NULL DEFAULT '*',
    "reason" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMP(3),

    CONSTRAINT "leaderboard_exclusions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_reports" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "reporter_user_id" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolved_by_user_id" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "game_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "entry_kind" TEXT NOT NULL DEFAULT 'solo',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "registration_opens_at" TIMESTAMP(3) NOT NULL,
    "registration_closes_at" TIMESTAMP(3) NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "capacity" INTEGER,
    "eligibility" JSONB,
    "scoring" JSONB NOT NULL,
    "prizes" JSONB NOT NULL,
    "entry_fee_cents" INTEGER NOT NULL DEFAULT 0,
    "cash_prize_cents" INTEGER NOT NULL DEFAULT 0,
    "created_by_user_id" TEXT NOT NULL,
    "finalized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_entries" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "user_id" TEXT,
    "guild_id" TEXT,
    "registered_by_user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'registered',
    "seed" INTEGER,
    "score" INTEGER,
    "rank" INTEGER,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_matches" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "entry_a_id" TEXT,
    "entry_b_id" TEXT,
    "winner_entry_id" TEXT,
    "score_a" INTEGER,
    "score_b" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reported_by_user_id" TEXT,
    "reported_at" TIMESTAMP(3),

    CONSTRAINT "event_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_notices" (
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_notices_pkey" PRIMARY KEY ("user_id","game_id")
);

-- CreateIndex
CREATE INDEX "ledger_entries_user_id_created_at_idx" ON "ledger_entries"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_kind_created_at_idx" ON "ledger_entries"("kind", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_user_id_idempotency_key_key" ON "ledger_entries"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "items_status_kind_idx" ON "items"("status", "kind");

-- CreateIndex
CREATE INDEX "items_creator_user_id_idx" ON "items"("creator_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_user_id_item_id_key" ON "inventory_items"("user_id", "item_id");

-- CreateIndex
CREATE INDEX "user_achievements_achievement_id_idx" ON "user_achievements"("achievement_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "blocks_blocked_user_id_idx" ON "blocks"("blocked_user_id");

-- CreateIndex
CREATE INDEX "guild_members_guild_id_idx" ON "guild_members"("guild_id");

-- CreateIndex
CREATE UNIQUE INDEX "guild_members_tenant_id_user_id_key" ON "guild_members"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "guild_requests_user_id_status_idx" ON "guild_requests"("user_id", "status");

-- CreateIndex
CREATE INDEX "guild_requests_guild_id_status_idx" ON "guild_requests"("guild_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "guild_requests_guild_id_user_id_kind_key" ON "guild_requests"("guild_id", "user_id", "kind");

-- CreateIndex
CREATE INDEX "guild_events_guild_id_created_at_idx" ON "guild_events"("guild_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_referrals_referred_user_id_key" ON "platform_referrals"("referred_user_id");

-- CreateIndex
CREATE INDEX "platform_referrals_referrer_user_id_status_idx" ON "platform_referrals"("referrer_user_id", "status");

-- CreateIndex
CREATE INDEX "game_referrals_referrer_user_id_game_id_instance_id_status_idx" ON "game_referrals"("referrer_user_id", "game_id", "instance_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "game_referrals_game_id_instance_id_referred_user_id_key" ON "game_referrals"("game_id", "instance_id", "referred_user_id");

-- CreateIndex
CREATE INDEX "game_participation_game_id_instance_id_idx" ON "game_participation"("game_id", "instance_id");

-- CreateIndex
CREATE INDEX "game_buffs_user_id_game_id_expires_at_idx" ON "game_buffs"("user_id", "game_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "game_buffs_user_id_source_key_key" ON "game_buffs"("user_id", "source_key");

-- CreateIndex
CREATE INDEX "leaderboard_exclusions_tenant_id_user_id_idx" ON "leaderboard_exclusions"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "content_reports_tenant_id_status_created_at_idx" ON "content_reports"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "content_reports_reporter_user_id_target_type_target_id_key" ON "content_reports"("reporter_user_id", "target_type", "target_id");

-- CreateIndex
CREATE INDEX "events_tenant_id_starts_at_idx" ON "events"("tenant_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "events_tenant_id_slug_key" ON "events"("tenant_id", "slug");

-- CreateIndex
CREATE INDEX "event_entries_event_id_status_idx" ON "event_entries"("event_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "event_entries_event_id_user_id_key" ON "event_entries"("event_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_entries_event_id_guild_id_key" ON "event_entries"("event_id", "guild_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_matches_event_id_round_slot_key" ON "event_matches"("event_id", "round", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "User_handleKey_key" ON "User"("handleKey");

-- CreateIndex
CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");

-- CreateIndex
CREATE UNIQUE INDEX "User_phoneE164_key" ON "User"("phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "guilds_tenant_id_tag_key" ON "guilds"("tenant_id", "tag");

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_creator_user_id_fkey" FOREIGN KEY ("creator_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipped_items" ADD CONSTRAINT "equipped_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipped_items" ADD CONSTRAINT "equipped_items_user_id_item_id_fkey" FOREIGN KEY ("user_id", "item_id") REFERENCES "inventory_items"("user_id", "item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocker_user_id_fkey" FOREIGN KEY ("blocker_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_user_id_fkey" FOREIGN KEY ("blocked_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_members" ADD CONSTRAINT "guild_members_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_members" ADD CONSTRAINT "guild_members_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_members" ADD CONSTRAINT "guild_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_requests" ADD CONSTRAINT "guild_requests_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_requests" ADD CONSTRAINT "guild_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_events" ADD CONSTRAINT "guild_events_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_referrals" ADD CONSTRAINT "platform_referrals_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_referrals" ADD CONSTRAINT "platform_referrals_referred_user_id_fkey" FOREIGN KEY ("referred_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_referrals" ADD CONSTRAINT "game_referrals_referrer_user_id_fkey" FOREIGN KEY ("referrer_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_referrals" ADD CONSTRAINT "game_referrals_referred_user_id_fkey" FOREIGN KEY ("referred_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_participation" ADD CONSTRAINT "game_participation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_buffs" ADD CONSTRAINT "game_buffs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutorial_completions" ADD CONSTRAINT "tutorial_completions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaderboard_exclusions" ADD CONSTRAINT "leaderboard_exclusions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_entries" ADD CONSTRAINT "event_entries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_entries" ADD CONSTRAINT "event_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_entries" ADD CONSTRAINT "event_entries_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_matches" ADD CONSTRAINT "event_matches_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_notices" ADD CONSTRAINT "release_notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written from here: constraints Prisma cannot express, append-only guards, and backfills.
-- Everything is additive; the previous app version keeps working against this schema.
-- ---------------------------------------------------------------------------------------------

-- A ticket balance can never go below zero, whatever code runs.
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_balance_nonnegative" CHECK ("balance" >= 0);
ALTER TABLE "items" ADD CONSTRAINT "items_price_nonnegative" CHECK ("price" IS NULL OR "price" >= 0);
ALTER TABLE "items" ADD CONSTRAINT "items_supply_not_oversold" CHECK ("max_supply" IS NULL OR "sold" <= "max_supply");

-- Real-money events are off (ADR-0011). Turning them on must be a deliberate, reviewed migration.
ALTER TABLE "events" ADD CONSTRAINT "events_no_real_money" CHECK ("entry_fee_cents" = 0 AND "cash_prize_cents" = 0);

-- The ledger and guild history are append-only, enforced in PostgreSQL like the pixel event log.
CREATE TRIGGER "ledger_entries_reject_update_delete"
BEFORE UPDATE OR DELETE ON "ledger_entries"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

CREATE TRIGGER "guild_events_reject_update_delete"
BEFORE UPDATE OR DELETE ON "guild_events"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

-- Usernames become unique platform-wide, ignoring case. They were only checked per university, so
-- if two accounts share one, the oldest keeps it and each later account gets a short stable suffix.
WITH ranked AS (
  SELECT "id", "publicHandle",
         row_number() OVER (PARTITION BY lower("publicHandle") ORDER BY "createdAt", "id") AS n
  FROM "User"
  WHERE "publicHandle" IS NOT NULL
)
UPDATE "User" u
SET "publicHandle" = CASE WHEN r.n = 1 THEN u."publicHandle"
                          ELSE left(u."publicHandle", 17) || '_' || substr(md5(u."id"), 1, 6) END,
    "handleKey" = lower(CASE WHEN r.n = 1 THEN u."publicHandle"
                             ELSE left(u."publicHandle", 17) || '_' || substr(md5(u."id"), 1, 6) END)
FROM ranked r
WHERE r."id" = u."id";

-- Every existing account gets its permanent invite code.
UPDATE "User" SET "referralCode" = upper(substr(md5("id" || ':invite'), 1, 10)) WHERE "referralCode" IS NULL;

-- Guilds move to one guild per player. Each member keeps their active guild (or, with none marked
-- active, the one they joined first). "guild_memberships" is left untouched as the historical record.
INSERT INTO "guild_members" ("id", "tenant_id", "guild_id", "user_id", "role", "joined_at")
SELECT 'gm_' || md5(m."id"), m."tenant_id", m."guild_id", m."user_id", 'member', m."created_at"
FROM (
  SELECT DISTINCT ON ("tenant_id", "user_id") *
  FROM "guild_memberships"
  ORDER BY "tenant_id", "user_id", "active" DESC, "created_at" ASC, "id" ASC
) m
ON CONFLICT DO NOTHING;

-- The founder owns the guild if they are still on its roster; otherwise its longest-standing member.
UPDATE "guild_members" gm SET "role" = 'owner'
FROM "guilds" g
WHERE gm."guild_id" = g."id" AND gm."user_id" = g."created_by_user_id";

UPDATE "guild_members" SET "role" = 'owner'
WHERE "id" IN (
  SELECT DISTINCT ON (x."guild_id") x."id"
  FROM "guild_members" x
  WHERE NOT EXISTS (SELECT 1 FROM "guild_members" o WHERE o."guild_id" = x."guild_id" AND o."role" = 'owner')
  ORDER BY x."guild_id", x."joined_at" ASC, x."id" ASC
);

INSERT INTO "guild_events" ("id", "tenant_id", "guild_id", "target_user_id", "type", "data")
SELECT 'ge_' || md5(gm."id"), gm."tenant_id", gm."guild_id", gm."user_id", 'member_carried_over',
       jsonb_build_object('role', gm."role")
FROM "guild_members" gm;

-- A membership that was not carried over (the player's other guilds) is recorded, never dropped.
INSERT INTO "guild_events" ("id", "tenant_id", "guild_id", "target_user_id", "type")
SELECT 'ge_' || md5(m."id" || ':history'), m."tenant_id", m."guild_id", m."user_id", 'membership_kept_as_history'
FROM "guild_memberships" m
WHERE NOT EXISTS (
  SELECT 1 FROM "guild_members" gm WHERE gm."guild_id" = m."guild_id" AND gm."user_id" = m."user_id"
);

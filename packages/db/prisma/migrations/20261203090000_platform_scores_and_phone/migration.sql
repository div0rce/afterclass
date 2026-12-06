-- Additive: daily game scores, phone verification codes, guild officer permissions.

-- Activity indicators are opt-in: nobody sees when a player last played until they turn it on.
ALTER TABLE "User" ALTER COLUMN "activityVisibility" SET DEFAULT 'nobody';
UPDATE "User" SET "activityVisibility" = 'nobody' WHERE "activityVisibility" = 'friends';

ALTER TABLE "guilds" ADD COLUMN "permissions" JSONB;

CREATE TABLE "game_days" (
    "user_id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "game_days_pkey" PRIMARY KEY ("user_id","game_id","day")
);

CREATE TABLE "phone_verifications" (
    "user_id" TEXT NOT NULL,
    "phone_e164" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sends" INTEGER NOT NULL DEFAULT 1,
    "window_started_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("user_id")
);

CREATE INDEX "game_days_tenant_id_game_id_day_idx" ON "game_days"("tenant_id", "game_id", "day");

ALTER TABLE "game_days" ADD CONSTRAINT "game_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "phone_verifications" ADD CONSTRAINT "phone_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "game_days" ADD CONSTRAINT "game_days_score_nonnegative" CHECK ("score" >= 0);

-- Everyone who already played Quad keeps their history: one participation row per canvas they
-- placed on, and their placements per day as scores.
INSERT INTO "game_participation" ("user_id", "game_id", "instance_id", "tenant_id", "first_at", "last_at")
SELECT e."user_id", 'quad', e."canvas_id", e."tenant_id", min(e."created_at"), max(e."created_at")
FROM "pixel_events" e
WHERE e."type" = 'PixelPlaced'
GROUP BY e."user_id", e."canvas_id", e."tenant_id"
ON CONFLICT DO NOTHING;

INSERT INTO "game_days" ("user_id", "game_id", "day", "tenant_id", "score")
SELECT e."user_id", 'quad', (e."created_at" AT TIME ZONE 'UTC')::date, e."tenant_id", count(*)
FROM "pixel_events" e
WHERE e."type" = 'PixelPlaced'
GROUP BY e."user_id", (e."created_at" AT TIME ZONE 'UTC')::date, e."tenant_id"
ON CONFLICT DO NOTHING;

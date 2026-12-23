-- Additive: tap drops, rotating codes, rare colours, seasons and The Hunt (docs/DROPS.md §8 to §11).
-- New columns on "drops" and "drop_claims" all have defaults, so every stored drop stays a printed
-- code with no season and no rare colour. Three new tables; no existing row changes.
ALTER TABLE "drops"
    ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'code',
    ADD COLUMN "season_id" TEXT,
    ADD COLUMN "rare_item_id" TEXT,
    ADD COLUMN "rare_one_in" INTEGER,
    ADD COLUMN "tag_uid" TEXT,
    ADD COLUMN "tag_counter" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "hint" TEXT;

ALTER TABLE "drops"
    ADD CONSTRAINT "drops_kind_check" CHECK ("kind" IN ('code', 'tag', 'rotating')),
    ADD CONSTRAINT "drops_rare_check" CHECK (("rare_item_id" IS NULL) = ("rare_one_in" IS NULL) AND ("rare_one_in" IS NULL OR "rare_one_in" BETWEEN 2 AND 1000)),
    ADD CONSTRAINT "drops_tag_counter_check" CHECK ("tag_counter" >= 0);

ALTER TABLE "drop_claims" ADD COLUMN "rare" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "drop_holds" (
    "id" TEXT NOT NULL,
    "drop_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "used_by_user_id" TEXT,

    CONSTRAINT "drop_holds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "drop_holds_used_check" CHECK (("used_at" IS NULL) = ("used_by_user_id" IS NULL))
);

CREATE TABLE "drop_seasons" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bonus_item_id" TEXT NOT NULL,
    "hunt" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" TEXT NOT NULL,
    "settled_at" TIMESTAMP(3),
    "result" JSONB,

    CONSTRAINT "drop_seasons_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "drop_seasons_window_check" CHECK ("ends_at" > "starts_at"),
    CONSTRAINT "drop_seasons_settled_check" CHECK (("settled_at" IS NULL) = ("result" IS NULL))
);

CREATE TABLE "drop_set_claims" (
    "season_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "completed_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drop_set_claims_pkey" PRIMARY KEY ("season_id","user_id")
);

CREATE INDEX "drops_season_id_idx" ON "drops"("season_id");
CREATE UNIQUE INDEX "drop_holds_token_hash_key" ON "drop_holds"("token_hash");
CREATE INDEX "drop_holds_drop_id_expires_at_idx" ON "drop_holds"("drop_id", "expires_at");
CREATE INDEX "drop_holds_expires_at_idx" ON "drop_holds"("expires_at");
CREATE INDEX "drop_holds_used_by_user_id_idx" ON "drop_holds"("used_by_user_id");
CREATE INDEX "drop_seasons_tenant_id_starts_at_idx" ON "drop_seasons"("tenant_id", "starts_at");
CREATE INDEX "drop_set_claims_user_id_idx" ON "drop_set_claims"("user_id");

ALTER TABLE "drops" ADD CONSTRAINT "drops_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "drop_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "drops" ADD CONSTRAINT "drops_rare_item_id_fkey" FOREIGN KEY ("rare_item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "drop_holds" ADD CONSTRAINT "drop_holds_drop_id_fkey" FOREIGN KEY ("drop_id") REFERENCES "drops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drop_holds" ADD CONSTRAINT "drop_holds_used_by_user_id_fkey" FOREIGN KEY ("used_by_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drop_seasons" ADD CONSTRAINT "drop_seasons_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drop_seasons" ADD CONSTRAINT "drop_seasons_bonus_item_id_fkey" FOREIGN KEY ("bonus_item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "drop_set_claims" ADD CONSTRAINT "drop_set_claims_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "drop_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drop_set_claims" ADD CONSTRAINT "drop_set_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

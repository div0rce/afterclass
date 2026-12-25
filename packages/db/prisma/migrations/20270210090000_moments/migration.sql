-- Playable moments (docs/MOMENTS.md): what a finished game leaves for the next player, and each
-- player's one try at it. Additive.
CREATE TABLE "moments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "facts" JSONB NOT NULL DEFAULT '{}',
    "play" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "moments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "moment_tries" (
    "moment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'open',
    "at" TIMESTAMP(3) NOT NULL,
    "settled_at" TIMESTAMP(3),

    CONSTRAINT "moment_tries_pkey" PRIMARY KEY ("moment_id","user_id")
);

CREATE UNIQUE INDEX "moments_tenant_id_game_type_owner_user_id_about_key" ON "moments"("tenant_id", "game", "type", "owner_user_id", "about");

CREATE INDEX "moments_tenant_id_expires_at_idx" ON "moments"("tenant_id", "expires_at");

CREATE INDEX "moments_owner_user_id_idx" ON "moments"("owner_user_id");

CREATE INDEX "moment_tries_user_id_at_idx" ON "moment_tries"("user_id", "at");

CREATE INDEX "moment_tries_outcome_at_idx" ON "moment_tries"("outcome", "at");

ALTER TABLE "moments" ADD CONSTRAINT "moments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "moments" ADD CONSTRAINT "moments_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "moment_tries" ADD CONSTRAINT "moment_tries_moment_id_fkey" FOREIGN KEY ("moment_id") REFERENCES "moments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "moment_tries" ADD CONSTRAINT "moment_tries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

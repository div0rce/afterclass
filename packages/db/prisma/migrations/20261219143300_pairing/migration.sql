-- Pairing (docs/PAIRING.md): the looking-for-a-guild flag, the duo queue and recent duo pairs. Additive.
-- CreateTable
CREATE TABLE "guild_seekers" (
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_seekers_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "duo_queue" (
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duo_queue_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "duo_pairs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "user_a" TEXT NOT NULL,
    "user_b" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duo_pairs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guild_seekers_tenant_id_idx" ON "guild_seekers"("tenant_id");

-- CreateIndex
CREATE INDEX "duo_queue_tenant_id_mode_joined_at_idx" ON "duo_queue"("tenant_id", "mode", "joined_at");

-- CreateIndex
CREATE INDEX "duo_pairs_user_a_created_at_idx" ON "duo_pairs"("user_a", "created_at");

-- CreateIndex
CREATE INDEX "duo_pairs_user_b_created_at_idx" ON "duo_pairs"("user_b", "created_at");

-- CreateIndex
CREATE INDEX "duo_pairs_tenant_id_mode_created_at_idx" ON "duo_pairs"("tenant_id", "mode", "created_at");

-- AddForeignKey
ALTER TABLE "guild_seekers" ADD CONSTRAINT "guild_seekers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duo_queue" ADD CONSTRAINT "duo_queue_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duo_pairs" ADD CONSTRAINT "duo_pairs_user_a_fkey" FOREIGN KEY ("user_a") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duo_pairs" ADD CONSTRAINT "duo_pairs_user_b_fkey" FOREIGN KEY ("user_b") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A pair is stored one way round, so "were these two paired lately" is one lookup and never two rows.
ALTER TABLE "duo_pairs" ADD CONSTRAINT "duo_pairs_ordered" CHECK ("user_a" < "user_b");

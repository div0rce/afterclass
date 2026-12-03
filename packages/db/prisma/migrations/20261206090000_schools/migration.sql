-- Additive: schools students ask for ("Add your school"), one row per university address that asked,
-- and the append-only record of staff actions. A school is never a tenant: nothing here makes a
-- campus playable.

CREATE TABLE "schools" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "domains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "threshold" INTEGER,
    "launch_games" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "merged_into_id" TEXT,
    "launch_notified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "school_interests" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "email_hash" TEXT NOT NULL,
    "verified_at" TIMESTAMP(3),
    "token_hash" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "sends" INTEGER NOT NULL DEFAULT 0,
    "notify_email" TEXT,
    "notify_consent_at" TIMESTAMP(3),
    "notified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_interests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "staff_actions" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_actions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "schools_slug_key" ON "schools"("slug");

CREATE INDEX "schools_name_key_idx" ON "schools"("name_key");

CREATE UNIQUE INDEX "school_interests_email_hash_key" ON "school_interests"("email_hash");

CREATE UNIQUE INDEX "school_interests_token_hash_key" ON "school_interests"("token_hash");

CREATE INDEX "school_interests_school_id_verified_at_idx" ON "school_interests"("school_id", "verified_at");

CREATE INDEX "school_interests_token_expires_at_idx" ON "school_interests"("token_expires_at");

CREATE INDEX "staff_actions_target_type_target_id_created_at_idx" ON "staff_actions"("target_type", "target_id", "created_at");

CREATE INDEX "staff_actions_actor_id_created_at_idx" ON "staff_actions"("actor_id", "created_at");

ALTER TABLE "schools" ADD CONSTRAINT "schools_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "school_interests" ADD CONSTRAINT "school_interests_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "staff_actions" ADD CONSTRAINT "staff_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces, held by the database as well.
ALTER TABLE "schools" ADD CONSTRAINT "schools_status_known" CHECK ("status" IN ('requested', 'eligible', 'approved', 'rejected'));
ALTER TABLE "schools" ADD CONSTRAINT "schools_threshold_positive" CHECK ("threshold" IS NULL OR "threshold" > 0);
ALTER TABLE "schools" ADD CONSTRAINT "schools_not_merged_into_itself" CHECK ("merged_into_id" IS NULL OR "merged_into_id" <> "id");
-- An address is kept only together with the moment its owner asked for the launch notice.
ALTER TABLE "school_interests" ADD CONSTRAINT "school_interests_address_needs_consent" CHECK ("notify_email" IS NULL OR "notify_consent_at" IS NOT NULL);

-- The record of staff actions is append-only, like the other audit tables.
CREATE TRIGGER "staff_actions_reject_update_delete"
BEFORE UPDATE OR DELETE ON "staff_actions"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

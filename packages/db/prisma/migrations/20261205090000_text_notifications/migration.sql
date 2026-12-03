-- Additive: text messages (SMS). Which categories a player turned on, the record of every time
-- that changed, numbers that replied STOP, every text asked for, and provider events already handled.
-- Nothing here turns a category on: a verified phone is not consent.

CREATE TABLE "text_preferences" (
    "user_id" TEXT NOT NULL,
    "game" BOOLEAN NOT NULL DEFAULT false,
    "event" BOOLEAN NOT NULL DEFAULT false,
    "social" BOOLEAN NOT NULL DEFAULT false,
    "release" BOOLEAN NOT NULL DEFAULT false,
    "welcomed_at" TIMESTAMP(3),
    "hinted_at" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "seen_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "text_preferences_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "text_consents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "disclosure" INTEGER,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "text_consents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "text_stops" (
    "phone_e164" TEXT NOT NULL,
    "stopped_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "text_stops_pkey" PRIMARY KEY ("phone_e164")
);

CREATE TABLE "text_messages" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "tenant_id" TEXT,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupe_key" TEXT,
    "body" TEXT,
    "path" TEXT,
    "link_code" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "error_code" TEXT,
    "significance" INTEGER NOT NULL DEFAULT 0,
    "batch_key" TEXT,
    "names" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "to_hash" TEXT,
    "due_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider_id" TEXT,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "clicked_at" TIMESTAMP(3),
    "stopped_at" TIMESTAMP(3),
    "played" BOOLEAN,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "text_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "text_webhook_events" (
    "id" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "text_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "text_consents_user_id_created_at_idx" ON "text_consents"("user_id", "created_at");

CREATE UNIQUE INDEX "text_messages_link_code_key" ON "text_messages"("link_code");

CREATE INDEX "text_messages_user_id_created_at_idx" ON "text_messages"("user_id", "created_at");

CREATE INDEX "text_messages_status_due_at_idx" ON "text_messages"("status", "due_at");

CREATE INDEX "text_messages_created_at_idx" ON "text_messages"("created_at");

CREATE INDEX "text_messages_sent_at_idx" ON "text_messages"("sent_at");

CREATE INDEX "text_messages_provider_id_idx" ON "text_messages"("provider_id");

CREATE INDEX "text_messages_to_hash_created_at_idx" ON "text_messages"("to_hash", "created_at");

CREATE UNIQUE INDEX "text_messages_user_id_dedupe_key_key" ON "text_messages"("user_id", "dedupe_key");

CREATE INDEX "text_webhook_events_received_at_idx" ON "text_webhook_events"("received_at");

ALTER TABLE "text_preferences" ADD CONSTRAINT "text_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "text_consents" ADD CONSTRAINT "text_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "text_messages" ADD CONSTRAINT "text_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Consent history is evidence: it is only ever added to, enforced here like the ticket ledger.
CREATE TRIGGER "text_consents_reject_update_delete"
BEFORE UPDATE OR DELETE ON "text_consents"
FOR EACH ROW EXECUTE FUNCTION "quad_reject_append_only_mutation"();

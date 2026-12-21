-- Additive: the feed (docs/FEED.md). Two new tables; no existing table or row changes.
-- An event is one thing that happened that its campus may read about, written once (the unique key
-- makes a writer safe to repeat). A pref is one player's last catch-up and their "hide me" switch.
-- Both are deleted with the account.
CREATE TABLE "feed_events" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actor_user_id" TEXT NOT NULL,
    "subject_user_id" TEXT,
    "ref" TEXT NOT NULL,
    "round" INTEGER,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "feed_prefs" (
    "user_id" TEXT NOT NULL,
    "seen_at" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_prefs_pkey" PRIMARY KEY ("user_id")
);

CREATE UNIQUE INDEX "feed_events_kind_actor_user_id_ref_key" ON "feed_events"("kind", "actor_user_id", "ref");
CREATE INDEX "feed_events_tenant_id_at_idx" ON "feed_events"("tenant_id", "at");
CREATE INDEX "feed_events_subject_user_id_idx" ON "feed_events"("subject_user_id");

ALTER TABLE "feed_events" ADD CONSTRAINT "feed_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_events" ADD CONSTRAINT "feed_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_events" ADD CONSTRAINT "feed_events_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_prefs" ADD CONSTRAINT "feed_prefs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

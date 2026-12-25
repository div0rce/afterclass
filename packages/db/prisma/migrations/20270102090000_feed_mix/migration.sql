-- Additive: the endless mix (docs/FEED.md §7). One new column with a default and three new tables;
-- no existing row changes. A show is one card sent to one player (deleted after 90 days and with
-- the account), a count is a campus's tally per kind of card, a mute is one player's "show less".
ALTER TABLE "feed_prefs" ADD COLUMN "tailor" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "feed_shows" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "known" BOOLEAN NOT NULL DEFAULT false,
    "random" BOOLEAN NOT NULL DEFAULT false,
    "arm" TEXT NOT NULL,
    "situation" TEXT NOT NULL,
    "served_at" TIMESTAMP(3) NOT NULL,
    "shown_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "less_at" TIMESTAMP(3),
    "ms" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "feed_shows_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "feed_counts" (
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "situation" TEXT NOT NULL,
    "shown" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "feed_counts_pkey" PRIMARY KEY ("tenant_id", "kind", "situation")
);

CREATE TABLE "feed_mutes" (
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_mutes_pkey" PRIMARY KEY ("user_id", "kind")
);

CREATE UNIQUE INDEX "feed_shows_user_id_day_slot_key" ON "feed_shows"("user_id", "day", "slot");
CREATE INDEX "feed_shows_user_id_served_at_idx" ON "feed_shows"("user_id", "served_at");
CREATE INDEX "feed_shows_served_at_idx" ON "feed_shows"("served_at");

ALTER TABLE "feed_shows" ADD CONSTRAINT "feed_shows_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_shows" ADD CONSTRAINT "feed_shows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_counts" ADD CONSTRAINT "feed_counts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_mutes" ADD CONSTRAINT "feed_mutes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

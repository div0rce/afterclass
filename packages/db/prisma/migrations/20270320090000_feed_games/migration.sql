-- Additive: which game a card of the mix was about, and a campus's counts for each game on each kind of card
-- (docs/FEED.md §7.3). Null for cards about no game and for every card served before this.
ALTER TABLE "feed_shows" ADD COLUMN "game" TEXT;

CREATE TABLE "feed_game_counts" (
    "tenant_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "shown" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "feed_game_counts_pkey" PRIMARY KEY ("tenant_id", "kind", "game")
);

ALTER TABLE "feed_game_counts" ADD CONSTRAINT "feed_game_counts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The homepage card can name any game's next step (docs/FEED.md §7.15): one more action a decision may hold.
ALTER TABLE "decisions" DROP CONSTRAINT "decisions_action_check";
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_action_check" CHECK ("action" IN ('territory', 'play_quad', 'play_game', 'sponsor_offer', 'plus_offer', 'store_offer', 'none'));

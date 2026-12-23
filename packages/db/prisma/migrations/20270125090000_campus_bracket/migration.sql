-- Additive: the campus bracket (docs/BRACKET.md). Three new tables; no existing row changes. A
-- bracket is a field of campus things, an entry is one of them, a vote is one player's call on one
-- matchup. Votes are deleted with the account.
CREATE TABLE "campus_brackets" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "start_day" TEXT NOT NULL,
    "matches" JSONB NOT NULL DEFAULT '[]',
    "winner_entry_id" TEXT,
    "votes" INTEGER,
    "voters" INTEGER,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMP(3),

    CONSTRAINT "campus_brackets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "campus_bracket_entries" (
    "id" TEXT NOT NULL,
    "bracket_id" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,

    CONSTRAINT "campus_bracket_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "campus_bracket_votes" (
    "id" TEXT NOT NULL,
    "bracket_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "entry_id" TEXT NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT true,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campus_bracket_votes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "campus_brackets_tenant_id_status_start_day_idx" ON "campus_brackets"("tenant_id", "status", "start_day");
CREATE UNIQUE INDEX "campus_bracket_entries_bracket_id_seed_key" ON "campus_bracket_entries"("bracket_id", "seed");
CREATE UNIQUE INDEX "campus_bracket_votes_bracket_id_round_slot_user_id_key" ON "campus_bracket_votes"("bracket_id", "round", "slot", "user_id");
CREATE INDEX "campus_bracket_votes_bracket_id_user_id_idx" ON "campus_bracket_votes"("bracket_id", "user_id");
CREATE INDEX "campus_bracket_votes_user_id_idx" ON "campus_bracket_votes"("user_id");

ALTER TABLE "campus_brackets" ADD CONSTRAINT "campus_brackets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campus_bracket_entries" ADD CONSTRAINT "campus_bracket_entries_bracket_id_fkey" FOREIGN KEY ("bracket_id") REFERENCES "campus_brackets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campus_bracket_votes" ADD CONSTRAINT "campus_bracket_votes_bracket_id_fkey" FOREIGN KEY ("bracket_id") REFERENCES "campus_brackets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campus_bracket_votes" ADD CONSTRAINT "campus_bracket_votes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campus_bracket_votes" ADD CONSTRAINT "campus_bracket_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

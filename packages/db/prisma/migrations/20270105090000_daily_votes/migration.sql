-- Additive: upvotes on a settled day's opinion split (docs/FEED.md §7.9). One new table; no existing
-- row changes. A player upvotes one answer of a settled day, once. Deleted with the account.
CREATE TABLE "daily_votes" (
    "tenant_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "user_id" TEXT NOT NULL,
    "answer_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_votes_pkey" PRIMARY KEY ("tenant_id", "day", "user_id")
);

CREATE INDEX "daily_votes_tenant_id_day_answer_id_idx" ON "daily_votes"("tenant_id", "day", "answer_id");
CREATE INDEX "daily_votes_user_id_idx" ON "daily_votes"("user_id");

ALTER TABLE "daily_votes" ADD CONSTRAINT "daily_votes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_votes" ADD CONSTRAINT "daily_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_votes" ADD CONSTRAINT "daily_votes_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "daily_answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The daily game's proven bank (docs/DAILY.md §6): a prompt whose day passed the entropy check is
-- `proven`. The status is a new value of an existing column, so the check that lists the values is
-- replaced by one that also allows it. Widening only: every stored row still passes, and the app
-- version before this one never writes the new value.
ALTER TABLE "daily_prompts" DROP CONSTRAINT "daily_prompts_status_check";
ALTER TABLE "daily_prompts" ADD CONSTRAINT "daily_prompts_status_check" CHECK ("status" IN ('draft', 'approved', 'proven', 'retired'));

-- What the entropy check made of a prompt's day (proven, retired or thin), kept apart from the status
-- that staff can change afterwards. Nullable: a prompt that has not run, or ran before this, has none.
ALTER TABLE "daily_prompts" ADD COLUMN "checked" TEXT;
ALTER TABLE "daily_prompts" ADD CONSTRAINT "daily_prompts_checked_check" CHECK ("checked" IS NULL OR "checked" IN ('proven', 'retired', 'thin'));

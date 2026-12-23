-- The daily game's proven bank (docs/DAILY.md §6): a prompt whose day passed the entropy check is
-- `proven`. The status is a new value of an existing column, so the check that lists the values is
-- replaced by one that also allows it. Widening only: every stored row still passes, and the app
-- version before this one never writes the new value.
ALTER TABLE "daily_prompts" DROP CONSTRAINT "daily_prompts_status_check";
ALTER TABLE "daily_prompts" ADD CONSTRAINT "daily_prompts_status_check" CHECK ("status" IN ('draft', 'approved', 'proven', 'retired'));

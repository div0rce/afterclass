-- Additive: one Burst counts as one play everywhere (docs/GAMEPLAY.md). A Burst's other cells are
-- PixelPlaced events of their own, marked until now only inside payload.g.burstOf. This adds that
-- mark as a nullable column so every count of plays can filter on it, and copies it onto the rows
-- already written. A nullable column with no default is a catalogue change, not a table rewrite.
--
-- The event log is append-only (20260628230000_append_only_guards): its UPDATE guard is set aside
-- for the one backfill statement and restored before COMMIT, all in one transaction, so a failure
-- anywhere leaves the guard and the rows as they were. Only a Burst's extra cells are touched.
--
-- A build that predates the column (the old one still serving during a deploy, or the one a
-- `release.sh rollback` brings back) writes the payload mark only. The insert trigger copies it into
-- burst_of whoever wrote the row, so no Burst ever escapes the filter.
BEGIN;

ALTER TABLE "pixel_events" ADD COLUMN "burst_of" INTEGER;

CREATE FUNCTION "pixel_events_burst_of_from_payload"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."burst_of" := COALESCE(NEW."burst_of", (NEW."payload" #>> '{g,burstOf}')::int);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "pixel_events_burst_of_on_insert"
BEFORE INSERT ON "pixel_events"
FOR EACH ROW EXECUTE FUNCTION "pixel_events_burst_of_from_payload"();

ALTER TABLE "pixel_events" DISABLE TRIGGER "pixel_events_reject_update_delete";
UPDATE "pixel_events" SET "burst_of" = ("payload" #>> '{g,burstOf}')::int
WHERE "type" = 'PixelPlaced' AND ("payload" #>> '{g,burstOf}') IS NOT NULL;
ALTER TABLE "pixel_events" ENABLE TRIGGER "pixel_events_reject_update_delete";

COMMIT;

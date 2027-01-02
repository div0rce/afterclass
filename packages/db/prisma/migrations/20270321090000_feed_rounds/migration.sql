-- Additive: rounds played in the feed (ADR-0067). A round is a solo run of a third kind, and one played
-- against what another player left says which moment that was. No foreign key: a moment is deleted long
-- after the run that met it has been decided, and the run stays.
ALTER TABLE "solo_runs" ADD COLUMN "moment_id" TEXT;
ALTER TABLE "solo_runs" DROP CONSTRAINT "solo_runs_kind_check";
ALTER TABLE "solo_runs" ADD CONSTRAINT "solo_runs_kind_check" CHECK (
  ("kind" = 'kit' AND "kit" IS NOT NULL AND "moment_id" IS NULL) OR ("kind" = 'plain' AND "moment_id" IS NULL) OR "kind" = 'round'
);

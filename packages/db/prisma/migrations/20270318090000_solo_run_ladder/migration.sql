-- A solo game with a ladder (docs/RUNS.md §8): the rung a run was played on, and whether it was beaten.
ALTER TABLE "solo_runs" ADD COLUMN "rung" INTEGER;
ALTER TABLE "solo_runs" ADD COLUMN "cleared" BOOLEAN;

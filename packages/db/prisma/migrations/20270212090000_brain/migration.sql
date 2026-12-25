-- The brain's thought beside each homepage decision (ADR-0035): what it would have shown and what each
-- move was worth to it, in cents. Null: it was not asked (a player not known to be 18 or older, or an
-- earlier row). Additive: one nullable column, no rewrite of the table.
ALTER TABLE "decisions" ADD COLUMN "thought" JSONB;

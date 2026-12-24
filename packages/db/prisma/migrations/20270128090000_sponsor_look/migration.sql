-- A shop's own look (docs/SPONSORS.md §15): what its keeper holds up, its color and its logo.
-- Additive. Null means the default drawn from the shop's name.
ALTER TABLE "sponsors" ADD COLUMN "art_kind" TEXT;
ALTER TABLE "sponsors" ADD COLUMN "art_color" TEXT;
ALTER TABLE "sponsors" ADD COLUMN "logo_url" TEXT;

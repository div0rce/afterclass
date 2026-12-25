-- Additive: the account ids of the people a waiting text names, in the order of "names", so a player
-- who deletes their account is taken out of it whatever username it was written under
-- (docs/PRIVACY.md §6). Empty for every existing row.
ALTER TABLE "text_messages" ADD COLUMN "about" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- The look of a profile page that an Afterclass+ subscriber picks (docs/PROFILES.md §5b): the name of
-- a color and of a card cut. Null is the plain look. Additive.
ALTER TABLE "User" ADD COLUMN "profile_color" TEXT;
ALTER TABLE "User" ADD COLUMN "profile_card" TEXT;
